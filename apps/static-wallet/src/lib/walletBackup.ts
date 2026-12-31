import { parseRecord } from "./model";
import { backupRecord, type BackupRecord } from "./session";

export type WalletBackup = { record: BackupRecord; revision: number };

type Ceremony =
  { purpose: "save"; record: BackupRecord; expectedRevision?: number } | { purpose: "restore" };

async function post(endpoint: "options" | "verify", body: object, localDeployment?: string) {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (localDeployment) headers.set("X-Wallet-Backup-Deployment", localDeployment);
  const response = await fetch("/api/wallet-backup/" + endpoint, {
    method: "POST",
    headers,
    cache: "no-store",
    redirect: "error",
    body: JSON.stringify(body),
  }).catch(() => {
    throw Error("Wallet backup is unavailable.");
  });
  if (response.status === 401)
    throw Error("Wallet backup could not be verified or committed. Use your primary passkey.");
  if (response.status === 429) throw Error("Wallet backup is busy. Try again shortly.");
  if (!response.ok) throw Error("Wallet backup is unavailable.");
  return response.json().catch(() => {
    throw Error("Invalid wallet backup acknowledgement.");
  });
}

/** Accept only dedicated backup challenges. Safe operations sign a 32-byte digest. */
function requestOptions(
  value: unknown,
  purpose: Ceremony["purpose"],
): PublicKeyCredentialRequestOptions {
  const options = value as PublicKeyCredentialRequestOptionsJSON | null;
  if (
    !options ||
    typeof options.challenge !== "string" ||
    options.challenge.length > 80 ||
    !/^[A-Za-z0-9_-]+$/.test(options.challenge) ||
    options.rpId !== location.hostname ||
    options.userVerification !== "required" ||
    !Array.isArray(options.allowCredentials) ||
    options.allowCredentials.length !== 0 ||
    options.timeout !== 300_000
  )
    throw Error("Invalid wallet backup challenge.");

  const prefix = "one-vault-backup:" + purpose + ":";
  const challenge = atob(options.challenge.replaceAll("-", "+").replaceAll("_", "/"));
  if (!challenge.startsWith(prefix) || challenge.length !== prefix.length + 32)
    throw Error("Invalid wallet backup challenge.");

  return {
    rpId: location.hostname,
    allowCredentials: [],
    userVerification: "required",
    timeout: options.timeout,
    challenge: Uint8Array.from(challenge, (byte) => byte.charCodeAt(0)),
  };
}

async function finish(ceremony: Ceremony, localDeployment?: string) {
  const begin = await post("options", ceremony, localDeployment);
  if (typeof begin?.attemptId !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(begin.attemptId))
    throw Error("Invalid wallet backup challenge.");
  const publicKey = requestOptions(begin.options, ceremony.purpose);
  const credential = await navigator.credentials.get({ publicKey }).catch((error: unknown) => {
    if (error instanceof DOMException && error.name === "NotAllowedError")
      throw Error("Passkey verification was cancelled or timed out.");
    throw error;
  });
  if (!(credential instanceof PublicKeyCredential)) throw Error("Passkey verification failed.");
  if (ceremony.purpose === "save" && credential.id !== ceremony.record.primary.id)
    throw Error("Use this wallet’s original primary passkey.");
  const result = await post("verify", {
    attemptId: begin.attemptId,
    assertion: credential.toJSON(),
  });
  return { credentialId: credential.id, result };
}

export function validRevision(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

export async function saveWalletBackup(
  record: BackupRecord,
  expectedRevision: number | undefined,
  localDeployment?: string,
) {
  const { result } = await finish({ purpose: "save", record, expectedRevision }, localDeployment);
  if (!validRevision(result?.revision)) throw Error("Wallet backup was not acknowledged.");
}

export async function restoreWalletBackups(
  chainId: number,
  localDeployment?: string,
): Promise<WalletBackup[]> {
  const { credentialId, result } = await finish({ purpose: "restore" }, localDeployment);
  if (!Array.isArray(result?.records)) throw Error("Invalid saved wallet backup.");
  const safes = new Set<string>();
  const records = result.records.map((entry: unknown) => {
    const { record: data, revision } = (entry ?? {}) as Partial<WalletBackup>;
    const record = parseRecord(JSON.stringify(data) ?? null);
    if (
      !record ||
      record.chainId !== chainId ||
      record.primary.id !== credentialId ||
      !validRevision(revision) ||
      safes.has(record.safe.toLowerCase())
    )
      throw Error("Invalid saved wallet backup.");
    safes.add(record.safe.toLowerCase());
    return { record: backupRecord(record), revision };
  });
  if (!records.length)
    throw Error("No saved wallet on this deployment. Use your original primary passkey.");
  return records;
}
