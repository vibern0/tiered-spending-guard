import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test } from "@playwright/test";
import { POST as optionsRoute } from "../src/app/api/wallet-backup/options/route.ts";
import { POST as verifyRoute } from "../src/app/api/wallet-backup/verify/route.ts";
import { migrateSQLiteWalletBackup } from "../src/app/api/wallet-backup/sqliteWalletBackupStore.ts";

const origin = "http://localhost:15180";
const migration = readFileSync(
  new URL("../migrations/001_wallet_reconnect.sql", import.meta.url),
  "utf8",
);
const names = [
  "WALLET_BACKUP_STORE",
  "WALLET_BACKUP_SQLITE_PATH",
  "WALLET_BACKUP_DEPLOYMENT_SCOPE",
  "STATIC_WALLET_LOCAL_DEPLOYMENT",
  "WALLET_BACKUP_ORIGIN",
  "IS_SEPOLIA_TESTNET",
];
const digest = (data) => createHash("sha256").update(data).digest();
let directory;
let env;

test.beforeEach(() => {
  env = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  directory = mkdtempSync(join(tmpdir(), "wallet-backup-route-"));
  Object.assign(process.env, {
    WALLET_BACKUP_STORE: "sqlite",
    WALLET_BACKUP_SQLITE_PATH: join(directory, "test.sqlite"),
    WALLET_BACKUP_DEPLOYMENT_SCOPE: "route-tests",
    WALLET_BACKUP_ORIGIN: origin,
  });
  delete process.env.IS_SEPOLIA_TESTNET;
  delete process.env.STATIC_WALLET_LOCAL_DEPLOYMENT;
  migrateSQLiteWalletBackup(process.env.WALLET_BACKUP_SQLITE_PATH, migration);
});

test.afterEach(() => {
  for (const [name, value] of Object.entries(env)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  rmSync(directory, { recursive: true, force: true });
});

function authenticator() {
  const keys = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const point = keys.publicKey.export({ format: "jwk" });
  const rawPoint = Buffer.concat([
    Buffer.from(point.x, "base64url"),
    Buffer.from(point.y, "base64url"),
  ]);
  const id = randomBytes(32).toString("base64url");
  const userHandle = randomBytes(32).toString("base64url");
  const record = {
    version: 2,
    chainId: 31337,
    safe: "0x" + "11".repeat(20),
    salt: "0x" + "22".repeat(32),
    initializer: "0x3344",
    primary: { id, publicKey: "0x" + rawPoint.toString("hex"), signer: "0x" + "55".repeat(20) },
  };
  function assertion(
    challenge,
    {
      rpId = "localhost",
      clientOrigin = origin,
      flags = 0x05,
      counter = 0,
      crossOrigin = false,
    } = {},
  ) {
    const client = Buffer.from(
      JSON.stringify({ type: "webauthn.get", challenge, origin: clientOrigin, crossOrigin }),
    );
    const data = Buffer.alloc(37);
    digest(rpId).copy(data);
    data[32] = flags;
    data.writeUInt32BE(counter, 33);
    const signature = sign("sha256", Buffer.concat([data, digest(client)]), keys.privateKey);
    return {
      id,
      rawId: id,
      type: "public-key",
      authenticatorAttachment: "platform",
      clientExtensionResults: {},
      response: {
        clientDataJSON: client.toString("base64url"),
        authenticatorData: data.toString("base64url"),
        signature: signature.toString("base64url"),
        userHandle,
      },
    };
  }
  return { record, assertion };
}

function post(route, payload, headers = {}) {
  const path = route === optionsRoute ? "options" : "verify";
  return route(
    new Request(origin + "/api/wallet-backup/" + path, {
      method: "POST",
      body: JSON.stringify(payload),
      headers: {
        origin,
        "content-type": "application/json",
        "x-wallet-backup-deployment":
          process.env.STATIC_WALLET_LOCAL_DEPLOYMENT ?? process.env.WALLET_BACKUP_DEPLOYMENT_SCOPE,
        ...headers,
      },
    }),
  );
}

async function ceremony(purpose, data = {}) {
  const response = await post(optionsRoute, { purpose, ...data });
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  return response.json();
}

async function failure(response, status = 401) {
  expect(response.status).toBe(status);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(Object.keys(await response.json())).toEqual(["error"]);
  expect(response.headers.get("set-cookie")).toBeNull();
}

function verify({ attemptId }, assertion) {
  return post(verifyRoute, { attemptId, assertion });
}

async function save(key) {
  const attempt = await ceremony("save", { record: key.record });
  return verify(attempt, key.assertion(attempt.options.challenge));
}

test("first saves legacy metadata with its original passkey, then restores scoped records", async () => {
  const key = authenticator();
  const attempt = await ceremony("save", { record: key.record });
  expect(attempt.options).toMatchObject({
    allowCredentials: [],
    userVerification: "required",
    rpId: "localhost",
    timeout: 300_000,
  });
  const challenge = Buffer.from(attempt.options.challenge, "base64url");
  expect(challenge.subarray(0, -32).toString()).toBe("one-vault-backup:save:");
  const saved = await verify(attempt, key.assertion(attempt.options.challenge));
  expect(saved.status).toBe(200);
  expect(saved.headers.get("set-cookie")).toBeNull();
  expect(await saved.json()).toEqual({ revision: 1 });

  const other = authenticator();
  const unrelated = await ceremony("restore");
  await failure(await verify(unrelated, other.assertion(unrelated.options.challenge)));
  const restore = await ceremony("restore");
  expect(Buffer.from(restore.options.challenge, "base64url").subarray(0, -32).toString()).toBe(
    "one-vault-backup:restore:",
  );
  const recovered = await verify(restore, key.assertion(restore.options.challenge));
  expect(recovered.status).toBe(200);
  expect(recovered.headers.get("cache-control")).toBe("no-store");
  expect(await recovered.json()).toEqual({ records: [{ record: key.record, revision: 1 }] });

  process.env.WALLET_BACKUP_DEPLOYMENT_SCOPE = "fresh-fixture";
  const isolated = await ceremony("restore");
  expect(await (await verify(isolated, key.assertion(isolated.options.challenge))).json()).toEqual({
    records: [],
  });
});

test("rejects a wrong key, wrong credential ID, or missing handle and requires a new attempt", async () => {
  const key = authenticator();
  const other = authenticator();
  for (const alter of [
    (challenge) => key.assertion(challenge + "A"),
    (challenge) => other.assertion(challenge),
    (challenge) => ({
      ...other.assertion(challenge),
      id: key.record.primary.id,
      rawId: key.record.primary.id,
    }),
    (challenge) => {
      const assertion = key.assertion(challenge);
      delete assertion.response.userHandle;
      return assertion;
    },
  ]) {
    const attempt = await ceremony("save", { record: key.record });
    await failure(await verify(attempt, alter(attempt.options.challenge)));
    await failure(await verify(attempt, key.assertion(attempt.options.challenge)));
  }
  const attempt = await ceremony("restore");
  await failure(await verify(attempt, key.assertion(attempt.options.challenge)));
});

test("rejects absent user verification, wrong origin/RP and cross-origin client data", async () => {
  const key = authenticator();
  for (const invalid of [
    { flags: 0x01 },
    { clientOrigin: "https://another.example" },
    { rpId: "another.example" },
    { crossOrigin: true },
  ]) {
    const attempt = await ceremony("save", { record: key.record });
    await failure(await verify(attempt, key.assertion(attempt.options.challenge, invalid)));
  }
});

test("keeps purpose and save payload fixed and consumes successful assertions once", async () => {
  const key = authenticator();
  const saveAttempt = await ceremony("save", { record: key.record });
  const restoreAttempt = await ceremony("restore");
  await failure(await verify(restoreAttempt, key.assertion(saveAttempt.options.challenge)));
  const assertion = key.assertion(saveAttempt.options.challenge);
  await failure(
    await post(verifyRoute, {
      attemptId: saveAttempt.attemptId,
      assertion,
      record: { ...key.record, salt: "0x" + "77".repeat(32) },
    }),
  );
  await failure(await verify(saveAttempt, assertion));

  const fresh = await ceremony("save", { record: key.record });
  const valid = key.assertion(fresh.options.challenge);
  expect((await verify(fresh, valid)).status).toBe(200);
  await failure(await verify(fresh, valid));

  const recover = await ceremony("restore");
  const result = await verify(recover, key.assertion(recover.options.challenge));
  expect(await result.json()).toEqual({ records: [{ record: key.record, revision: 1 }] });
});

test("rejects expired or wrong-deployment attempts", async () => {
  const key = authenticator();
  const expired = await ceremony("save", { record: key.record });
  const db = new DatabaseSync(process.env.WALLET_BACKUP_SQLITE_PATH);
  db.prepare("UPDATE wallet_backup_attempts SET expires_at = 0 WHERE id = ?").run(
    expired.attemptId,
  );
  db.close();
  await failure(await verify(expired, key.assertion(expired.options.challenge)));

  const attempt = await ceremony("save", { record: key.record });
  process.env.WALLET_BACKUP_DEPLOYMENT_SCOPE = "different-fixture";
  await failure(await verify(attempt, key.assertion(attempt.options.challenge)));
});

test("a fresh local deployment rejects stale options and keeps the original backup scoped", async () => {
  const key = authenticator();
  process.env.STATIC_WALLET_LOCAL_DEPLOYMENT = "old-fixture";
  expect((await save(key)).status).toBe(200);
  const oldAttempt = await ceremony("save", { record: key.record });
  process.env.STATIC_WALLET_LOCAL_DEPLOYMENT = "fresh-fixture";

  for (const deployment of ["old-fixture", ""]) {
    const headers = { "x-wallet-backup-deployment": deployment };
    await failure(await post(optionsRoute, { purpose: "save", record: key.record }, headers));
    await failure(await post(optionsRoute, { purpose: "restore" }, headers));
  }
  await failure(await verify(oldAttempt, key.assertion(oldAttempt.options.challenge)));
  const fresh = await ceremony("restore");
  expect(await (await verify(fresh, key.assertion(fresh.options.challenge))).json()).toEqual({
    records: [],
  });

  process.env.STATIC_WALLET_LOCAL_DEPLOYMENT = "old-fixture";
  const old = await ceremony("restore");
  expect(await (await verify(old, key.assertion(old.options.challenge))).json()).toEqual({
    records: [{ record: key.record, revision: 1 }],
  });
});

test("requires same-origin JSON and rejects oversized and unreviewed inputs", async () => {
  const key = authenticator();
  for (const route of [optionsRoute, verifyRoute]) {
    await failure(await post(route, {}, { origin: "https://another.example" }), 403);
    await failure(await post(route, {}, { "sec-fetch-site": "cross-site" }), 403);
    await failure(await post(route, { oversized: "x".repeat(65_536) }), 413);
  }
  for (const invalid of [
    { purpose: "restore", record: key.record },
    { purpose: "save", record: { ...key.record, chainId: 11155111 } },
    { purpose: "save", record: { ...key.record, pending: {} } },
    { purpose: "save", record: { ...key.record, salt: [key.record.salt] } },
    {
      purpose: "save",
      record: {
        ...key.record,
        primary: { ...key.record.primary, publicKey: [key.record.primary.publicKey] },
      },
    },
    { purpose: "save", record: key.record, expectedRevision: 0 },
    { purpose: "save", record: key.record, scope: "caller-selected" },
  ]) {
    await failure(await post(optionsRoute, invalid), 400);
  }
});

test("rejects a counter regression, changed backup eligibility and wrong pinned handle", async () => {
  const key = authenticator();
  const first = await ceremony("save", { record: key.record });
  expect((await verify(first, key.assertion(first.options.challenge, { counter: 1 }))).status).toBe(
    200,
  );

  for (const [flags, counter] of [
    [0x05, 1],
    [0x0d, 2],
  ]) {
    const attempt = await ceremony("restore");
    await failure(
      await verify(attempt, key.assertion(attempt.options.challenge, { flags, counter })),
    );
  }

  const laterSave = await ceremony("save", { record: key.record });
  const wrongHandle = key.assertion(laterSave.options.challenge, { counter: 2 });
  wrongHandle.response.userHandle = randomBytes(32).toString("base64url");
  await failure(await verify(laterSave, wrongHandle));
  const laterRestore = await ceremony("restore");
  expect(
    (await verify(laterRestore, key.assertion(laterRestore.options.challenge, { counter: 2 })))
      .status,
  ).toBe(200);
});

test("fails closed when the store is disabled or unavailable", async () => {
  const key = authenticator();
  expect((await save(key)).status).toBe(200);
  const attempt = await ceremony("restore");
  delete process.env.WALLET_BACKUP_STORE;
  await failure(await post(optionsRoute, { purpose: "restore" }), 503);
  process.env.WALLET_BACKUP_STORE = "sqlite";
  rmSync(process.env.WALLET_BACKUP_SQLITE_PATH);
  await failure(await verify(attempt, key.assertion(attempt.options.challenge)), 503);
});

test("accepts synced zero-counter assertions while recording backup state changes", async () => {
  const key = authenticator();
  const first = await ceremony("save", { record: key.record });
  expect(
    (await verify(first, key.assertion(first.options.challenge, { flags: 0x0d }))).status,
  ).toBe(200);
  const restore = await ceremony("restore");
  const response = await verify(restore, key.assertion(restore.options.challenge, { flags: 0x1d }));
  expect(await response.json()).toEqual({ records: [{ record: key.record, revision: 1 }] });
  const db = new DatabaseSync(process.env.WALLET_BACKUP_SQLITE_PATH);
  try {
    expect(
      db.prepare("SELECT counter, device_type, backed_up FROM wallet_backup_credentials").get(),
    ).toEqual({ counter: 0, device_type: "multiDevice", backed_up: 1 });
  } finally {
    db.close();
  }
});

test("caps options and verification requests independently", async () => {
  const realNow = Date.now;
  const previousWindow = realNow() - 120_000;
  // Isolate both rate windows from the other tests sharing this route runtime.
  Date.now = () => previousWindow;
  try {
    for (const [route, body, limit, ordinaryStatus] of [
      [optionsRoute, { purpose: "restore" }, 60, 200],
      [verifyRoute, {}, 120, 401],
    ]) {
      for (let request = 0; request < limit; request++) {
        expect((await post(route, body)).status).toBe(ordinaryStatus);
      }
      await failure(await post(route, body), 429);
    }
  } finally {
    Date.now = realNow;
  }
});
