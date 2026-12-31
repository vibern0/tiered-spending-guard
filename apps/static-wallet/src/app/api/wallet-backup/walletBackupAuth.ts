import { randomBytes } from "node:crypto";
import {
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
  type AuthenticationResponseJSON,
} from "@simplewebauthn/server";
import { cose, decodeClientDataJSON, isoCBOR } from "@simplewebauthn/server/helpers";
import { parseRecord } from "../../../lib/model";
import { getWalletBackupStore } from "./walletBackupConfig";
import { isSepoliaWallet } from "../../walletNetwork";
import type { BackupAttempt, BackupRecord, WalletBackupStore } from "./walletBackupStore";

const attemptLifetime = 300_000;
const bodyLimit = 32_768;
const responseHeaders = { "Cache-Control": "no-store" };
const errors = {
  400: "Invalid wallet backup request.",
  401: "Wallet backup could not be verified or committed. Start again.",
  403: "Wallet backup requires a same-origin request.",
  413: "Wallet backup request is too large.",
  429: "Too many wallet backup requests. Try again shortly.",
  503: "Wallet backup is unavailable.",
} as const;

class RequestRejected extends Error {
  constructor(readonly status: keyof typeof errors) {
    super(errors[status]);
  }
}

function reject(status: keyof typeof errors): never {
  throw new RequestRejected(status);
}

function isObject(input: unknown): input is Record<string, unknown> {
  return typeof input === "object" && input !== null && !Array.isArray(input);
}

function hasOnly(value: Record<string, unknown>, fields: string[]) {
  return Object.keys(value).every((field) => fields.includes(field));
}

function base64url(value: unknown, maximum: number): value is string {
  if (
    typeof value !== "string" ||
    value.length > Math.ceil((maximum * 4) / 3) ||
    !/^[A-Za-z0-9_-]+$/.test(value)
  )
    return false;
  const bytes = Buffer.from(value, "base64url");
  return bytes.length <= maximum && bytes.toString("base64url") === value;
}

function readRecord(value: unknown, chainId: number): BackupRecord {
  if (
    !isObject(value) ||
    !hasOnly(value, [
      "version",
      "chainId",
      "safe",
      "salt",
      "initializer",
      "primary",
      "secondary",
      "recipients",
    ]) ||
    typeof value.safe !== "string" ||
    typeof value.salt !== "string" ||
    typeof value.initializer !== "string" ||
    (value.recipients !== undefined &&
      (!Array.isArray(value.recipients) ||
        !value.recipients.every((recipient) => typeof recipient === "string")))
  )
    reject(400);
  const credentials = [value.primary, ...(value.secondary === undefined ? [] : [value.secondary])];
  for (const credential of credentials) {
    if (
      !isObject(credential) ||
      !hasOnly(credential, ["id", "publicKey", "signer"]) ||
      !base64url(credential.id, 1023) ||
      typeof credential.publicKey !== "string" ||
      typeof credential.signer !== "string"
    )
      reject(400);
  }
  const record = parseRecord(JSON.stringify(value));
  if (
    !record ||
    record.chainId !== chainId ||
    (record.secondary &&
      (record.primary.id === record.secondary.id ||
        record.primary.publicKey.toLowerCase() === record.secondary.publicKey.toLowerCase() ||
        record.primary.signer.toLowerCase() === record.secondary.signer.toLowerCase()))
  )
    reject(400);
  return record;
}

function readAssertion(value: unknown) {
  if (
    !isObject(value) ||
    !hasOnly(value, [
      "id",
      "rawId",
      "type",
      "response",
      "authenticatorAttachment",
      "clientExtensionResults",
    ]) ||
    !base64url(value.id, 1023) ||
    value.id !== value.rawId ||
    value.type !== "public-key" ||
    (value.authenticatorAttachment !== undefined &&
      value.authenticatorAttachment !== "platform" &&
      value.authenticatorAttachment !== "cross-platform") ||
    !isObject(value.clientExtensionResults) ||
    Object.keys(value.clientExtensionResults).length !== 0 ||
    !isObject(value.response)
  )
    reject(401);
  const response = value.response;
  if (
    !hasOnly(response, ["clientDataJSON", "authenticatorData", "signature", "userHandle"]) ||
    !base64url(response.clientDataJSON, 4096) ||
    !base64url(response.authenticatorData, 2048) ||
    !base64url(response.signature, 80) ||
    !base64url(response.userHandle, 64)
  )
    reject(401);
  const assertion: AuthenticationResponseJSON = {
    id: value.id,
    rawId: value.id,
    type: "public-key",
    authenticatorAttachment: value.authenticatorAttachment,
    clientExtensionResults: {},
    response: {
      clientDataJSON: response.clientDataJSON,
      authenticatorData: response.authenticatorData,
      signature: response.signature,
      userHandle: response.userHandle,
    },
  };
  return { assertion, userHandle: response.userHandle };
}

function backupOrigin() {
  const configured = process.env.WALLET_BACKUP_ORIGIN;
  if (!configured) reject(503);
  const url = new URL(configured);
  const localHttp =
    !isSepoliaWallet() &&
    url.protocol === "http:" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (configured !== url.origin || (url.protocol !== "https:" && !localHttp)) reject(503);
  return { origin: url.origin, rpId: url.hostname };
}

async function readBody(request: Request) {
  if (
    request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json"
  )
    reject(400);
  if (Number(request.headers.get("content-length")) > bodyLimit) reject(413);
  const reader = request.body?.getReader();
  if (!reader) reject(400);
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > bodyLimit) {
        void reader.cancel().catch(() => undefined);
        reject(413);
      }
      chunks.push(value);
    }
    const value: unknown = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)),
    );
    if (!isObject(value)) reject(400);
    return value;
  } catch (error) {
    if (error instanceof RequestRejected) throw error;
    reject(400);
  } finally {
    reader.releaseLock();
  }
}

type Endpoint = "options" | "verify";
const windows = { options: { start: 0, count: 0 }, verify: { start: 0, count: 0 } };

function limitRequests(endpoint: Endpoint, now: number) {
  // Local per-runtime fixed windows. SQLite separately caps outstanding attempts across workers.
  const window = windows[endpoint];
  if (now < window.start || now >= window.start + 60_000) {
    window.start = now;
    window.count = 0;
  }
  if (window.count >= (endpoint === "options" ? 60 : 120)) reject(429);
  window.count++;
}

function challengePrefix(purpose: BackupAttempt["purpose"]) {
  return Buffer.from(`one-vault-backup:${purpose}:`);
}

type Ceremony = {
  store: WalletBackupStore;
  scope: string;
  chainId: BackupRecord["chainId"];
  origin: string;
  rpId: string;
};

async function issueOptions(
  body: Record<string, unknown>,
  { store, chainId, scope, origin, rpId }: Ceremony,
) {
  const purpose = body.purpose;
  if (purpose !== "save" && purpose !== "restore") reject(400);
  if (!hasOnly(body, purpose === "save" ? ["purpose", "record", "expectedRevision"] : ["purpose"]))
    reject(400);

  const expectedRevision = body.expectedRevision;
  if (
    expectedRevision !== undefined &&
    (typeof expectedRevision !== "number" ||
      !Number.isSafeInteger(expectedRevision) ||
      expectedRevision < 1)
  )
    reject(400);
  const data =
    purpose === "save"
      ? ({ purpose, record: readRecord(body.record, chainId), expectedRevision } as const)
      : ({ purpose } as const);
  const options = await generateAuthenticationOptions({
    rpID: rpId,
    challenge: Buffer.concat([challengePrefix(purpose), randomBytes(32)]),
    timeout: attemptLifetime,
    userVerification: "required",
    allowCredentials: [],
  });
  const now = Date.now();
  const id = randomBytes(32).toString("base64url");
  await store.pruneExpiredAttempts(now);
  if (
    !(await store.putAttempt({
      id,
      scope,
      origin,
      rpId,
      challenge: options.challenge,
      createdAt: now,
      expiresAt: now + attemptLifetime,
      ...data,
    }))
  )
    reject(429);
  return { attemptId: id, options };
}

/** Encode the wallet's existing raw ES256 point with the verifier's published COSE/CBOR helpers. */
function coseKey(publicKey: BackupRecord["primary"]["publicKey"]) {
  const point = Buffer.from(publicKey.slice(2), "hex");
  return isoCBOR.encode(
    new Map<number, number | Uint8Array>([
      [cose.COSEKEYS.kty, cose.COSEKTY.EC2],
      [cose.COSEKEYS.alg, cose.COSEALG.ES256],
      [cose.COSEKEYS.crv, cose.COSECRV.P256],
      [cose.COSEKEYS.x, point.subarray(0, 32)],
      [cose.COSEKEYS.y, point.subarray(32)],
    ]),
  );
}

async function verifyAssertion(
  assertion: AuthenticationResponseJSON,
  attempt: BackupAttempt,
  publicKey: BackupRecord["primary"]["publicKey"],
  counter: number,
) {
  try {
    const client = decodeClientDataJSON(assertion.response.clientDataJSON);
    if (
      (client.crossOrigin !== undefined && client.crossOrigin !== false) ||
      client.topOrigin !== undefined
    )
      reject(401);
    const result = await verifyAuthenticationResponse({
      response: assertion,
      expectedChallenge: attempt.challenge,
      expectedOrigin: attempt.origin,
      expectedRPID: attempt.rpId,
      expectedType: "webauthn.get",
      requireUserVerification: true,
      credential: { id: assertion.id, publicKey: coseKey(publicKey), counter },
    });
    if (!result.verified) reject(401);
    return result.authenticationInfo;
  } catch {
    // The verifier's exception messages can contain assertion and challenge data.
    reject(401);
  }
}

async function finish(
  body: Record<string, unknown>,
  { store, scope, origin, rpId, chainId }: Ceremony,
) {
  if (!base64url(body.attemptId, 32) || body.attemptId.length !== 43) reject(401);
  const attempt = await store.consumeAttempt(body.attemptId, scope, Date.now());
  if (
    !attempt ||
    attempt.scope !== scope ||
    attempt.origin !== origin ||
    attempt.rpId !== rpId ||
    !hasOnly(body, ["attemptId", "assertion"]) ||
    (attempt.purpose === "save" && attempt.record.chainId !== chainId)
  )
    reject(401);
  const prefix = challengePrefix(attempt.purpose);
  const challenge = Buffer.from(attempt.challenge, "base64url");
  if (
    challenge.length !== prefix.length + 32 ||
    !challenge.subarray(0, prefix.length).equals(prefix)
  )
    reject(401);

  const { assertion, userHandle } = readAssertion(body.assertion);
  const record = attempt.purpose === "save" ? attempt.record : undefined;
  if (record && assertion.id !== record.primary.id) reject(401);
  const lookup = { rpId, credentialId: assertion.id, userHandle };
  const priorCredential = await store.findCredential(lookup);
  const publicKey = priorCredential?.publicKey ?? record?.primary.publicKey;
  if (!publicKey || (record && record.primary.publicKey !== publicKey)) reject(401);
  const info = await verifyAssertion(assertion, attempt, publicKey, priorCredential?.counter ?? 0);
  if (priorCredential && info.credentialDeviceType !== priorCredential.deviceType) reject(401);
  const now = Date.now();
  if (now >= attempt.expiresAt) reject(401);

  const credential = {
    ...lookup,
    publicKey,
    counter: info.newCounter,
    deviceType: info.credentialDeviceType,
    backedUp: info.credentialBackedUp,
  };
  if (attempt.purpose === "save") {
    const revision = await store.commitSave({
      scope,
      now,
      credential,
      priorCredential,
      record: attempt.record,
      expectedRevision: attempt.expectedRevision,
    });
    if (revision === null) reject(401);
    return { revision };
  }
  if (!priorCredential) reject(401);
  const records = await store.commitRestore({ scope, now, credential, priorCredential });
  if (records === null) reject(401);
  return { records };
}

export async function walletBackupResponse(request: Request, endpoint: Endpoint) {
  try {
    const relyingParty = backupOrigin();
    const site = request.headers.get("sec-fetch-site");
    if (request.headers.get("origin") !== relyingParty.origin || (site && site !== "same-origin"))
      reject(403);
    limitRequests(endpoint, Date.now());
    const body = await readBody(request);
    const connection = getWalletBackupStore();
    if (!connection) reject(503);
    try {
      if (
        endpoint === "options" &&
        connection.chainId === 31337 &&
        request.headers.get("x-wallet-backup-deployment") !== connection.deployment
      )
        reject(401);
      const context = { ...relyingParty, ...connection };
      const result = await (endpoint === "options"
        ? issueOptions(body, context)
        : finish(body, context));
      return Response.json(result, { headers: responseHeaders });
    } finally {
      connection.close();
    }
  } catch (error) {
    const status = error instanceof RequestRejected ? error.status : 503;
    return Response.json({ error: errors[status] }, { status, headers: responseHeaders });
  }
}
