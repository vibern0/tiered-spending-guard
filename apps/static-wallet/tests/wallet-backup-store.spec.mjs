import { mkdtempSync, rmSync, chmodSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Worker } from "node:worker_threads";
import { expect, test } from "@playwright/test";
import {
  migrateSQLiteWalletBackup,
  openSQLiteWalletBackup,
} from "../src/app/api/wallet-backup/sqliteWalletBackupStore.ts";
import { getWalletBackupStore } from "../src/app/api/wallet-backup/walletBackupConfig.ts";

const migration = readFileSync(
  new URL("../migrations/001_wallet_reconnect.sql", import.meta.url),
  "utf8",
);
const now = 1_798_000_000_000;
const scope = "31337:fixture-one";
const anotherScope = "31337:fixture-two";
const origin = "http://localhost:15180";
const credential = {
  rpId: "localhost",
  credentialId: "aWQ",
  userHandle: "dXNlcg",
  publicKey: "0x" + "12".repeat(64),
  counter: 0,
  deviceType: "multiDevice",
  backedUp: true,
};
const record = {
  version: 2,
  chainId: 31337,
  safe: "0x" + "11".repeat(20),
  salt: "0x" + "22".repeat(32),
  initializer: "0x33",
  primary: {
    id: credential.credentialId,
    publicKey: credential.publicKey,
    signer: "0x" + "44".repeat(20),
  },
};
const edited = {
  ...record,
  secondary: {
    id: "c2Vjb25kYXJ5",
    publicKey: "0x" + "34".repeat(64),
    signer: "0x" + "66".repeat(20),
  },
  recipients: ["0x" + "55".repeat(20)],
};
const attempt = {
  id: "attempt",
  scope,
  origin,
  rpId: credential.rpId,
  challenge: "challenge",
  purpose: "save",
  record,
  expectedRevision: undefined,
  createdAt: now,
  expiresAt: now + 300_000,
};

function save(priorCredential = null, changes = {}) {
  return { scope, now, credential, priorCredential, record, ...changes };
}

function backupStoreContract(openFixture) {
  test("scopes attempts, credential lookup, and records", async () => {
    const { store } = openFixture();
    await expect(store.putAttempt(attempt)).resolves.toBe(true);
    await expect(store.consumeAttempt(attempt.id, anotherScope, now)).resolves.toBeNull();
    await expect(store.consumeAttempt(attempt.id, scope, now)).resolves.toEqual(attempt);
    await expect(store.commitSave(save())).resolves.toBe(1);

    const priorCredential = await store.findCredential(credential);
    expect(priorCredential).toEqual({ ...credential, revision: 1 });
    await expect(store.findCredential({ ...credential, rpId: "example.com" })).resolves.toBeNull();
    await expect(store.findCredential({ ...credential, userHandle: "other" })).resolves.toBeNull();
    await expect(
      store.commitRestore({ scope: anotherScope, now, credential, priorCredential }),
    ).resolves.toEqual([]);

    const freshCredential = await store.findCredential(credential);
    const anotherRecord = { ...record, safe: "0x" + "66".repeat(20) };
    await expect(
      store.commitSave(save(freshCredential, { scope: anotherScope, record: anotherRecord })),
    ).resolves.toBe(1);
    await expect(
      store.commitRestore({
        scope,
        now,
        credential,
        priorCredential: await store.findCredential(credential),
      }),
    ).resolves.toEqual([{ record, revision: 1 }]);
  });

  test("rejects expired attempts and prunes them", async () => {
    const { store } = openFixture();
    await store.putAttempt(attempt);
    await expect(store.consumeAttempt(attempt.id, scope, attempt.expiresAt)).resolves.toBeNull();
    await store.pruneExpiredAttempts(attempt.expiresAt);
    await expect(store.putAttempt(attempt)).resolves.toBe(true);
  });

  test("bounds outstanding attempts across connections and releases expired slots", async () => {
    const { store, second } = openFixture();
    for (let index = 0; index < 256; index += 1) {
      await expect(store.putAttempt({ ...attempt, id: String(index) })).resolves.toBe(true);
    }
    await expect(second.putAttempt(attempt)).resolves.toBe(false);
    await expect(
      second.putAttempt({
        ...attempt,
        createdAt: attempt.expiresAt,
        expiresAt: attempt.expiresAt + 300_000,
      }),
    ).resolves.toBe(true);
  });

  test("allows one concurrent consume", async () => {
    const { store, consumeConcurrently } = openFixture();
    await store.putAttempt(attempt);
    const results = await consumeConcurrently(attempt.id, scope, now);
    expect(results.filter(Boolean)).toEqual([attempt]);
    expect(results.filter((result) => result === null)).toHaveLength(1);
  });

  test("pins credential binding and immutable setup", async () => {
    const { store } = openFixture();
    await store.commitSave(save());
    const prior = await store.findCredential(credential);
    const otherKey = "0x" + "66".repeat(64);
    const changedKey = { ...credential, publicKey: otherKey };
    await expect(
      store.commitSave(
        save(null, {
          credential: changedKey,
          record: { ...record, primary: { ...record.primary, publicKey: otherKey } },
        }),
      ),
    ).resolves.toBeNull();
    await expect(
      store.commitSave(save(prior, { credential: { ...credential, userHandle: "other" } })),
    ).resolves.toBeNull();
    await expect(
      store.commitSave(
        save(prior, { expectedRevision: 1, record: { ...record, initializer: "0xaa" } }),
      ),
    ).resolves.toBeNull();
    await expect(store.findCredential(credential)).resolves.toEqual(prior);
  });

  test("keeps exact retries stable and rejects stale revisions and authenticator state", async () => {
    const { store, second } = openFixture();
    await expect(store.commitSave(save(null, { expectedRevision: 5 }))).resolves.toBeNull();
    await expect(store.commitSave(save())).resolves.toBe(1);
    const first = await store.findCredential(credential);
    await expect(store.commitSave(save(first))).resolves.toBe(1);
    await expect(second.commitSave(save(first))).resolves.toBeNull();
    await expect(
      second.commitRestore({ scope, now, credential, priorCredential: first }),
    ).resolves.toBeNull();

    const fresh = await store.findCredential(credential);
    await expect(store.commitSave(save(fresh, { record: edited }))).resolves.toBeNull();
    await expect(
      store.commitSave(save(fresh, { record: edited, expectedRevision: 1 })),
    ).resolves.toBe(2);

    const newest = await store.findCredential(credential);
    await expect(second.commitSave(save(newest, { expectedRevision: 1 }))).resolves.toBeNull();
    await expect(
      second.commitSave(save(newest, { record: edited, expectedRevision: 1 })),
    ).resolves.toBe(2);
  });

  test("rolls back credential changes when the record write fails", async () => {
    const { store, failRecordWrite } = openFixture();
    const reset = failRecordWrite();
    await expect(store.commitSave(save())).rejects.toThrow();
    await expect(store.findCredential(credential)).resolves.toBeNull();
    reset();
    await expect(store.commitSave(save())).resolves.toBe(1);
    const priorCredential = await store.findCredential(credential);
    const resetUpdate = failRecordWrite("UPDATE");
    await expect(
      store.commitSave(save(priorCredential, { record: edited, expectedRevision: 1 })),
    ).rejects.toThrow();
    await expect(store.findCredential(credential)).resolves.toEqual(priorCredential);
    resetUpdate();
    await expect(store.commitRestore({ scope, now, credential, priorCredential })).resolves.toEqual(
      [{ record, revision: 1 }],
    );
  });

  test("reopens a durably committed record", async () => {
    const { store, reopen } = openFixture();
    await store.commitSave(save());
    const reopened = reopen();
    const priorCredential = await reopened.findCredential(credential);
    await expect(
      reopened.commitRestore({ scope, now, credential, priorCredential }),
    ).resolves.toEqual([{ record, revision: 1 }]);
  });
}

function consumeWorker(databasePath, args, gate) {
  const moduleUrl = new URL(
    "../src/app/api/wallet-backup/sqliteWalletBackupStore.ts",
    import.meta.url,
  ).href;
  const worker = new Worker(
    `
      const { parentPort, workerData } = require("node:worker_threads");
      (async () => {
        const { openSQLiteWalletBackup } = await import(workerData.moduleUrl);
        const store = openSQLiteWalletBackup(workerData.databasePath);
        try {
          const gate = new Int32Array(workerData.gate);
          Atomics.add(gate, 0, 1);
          Atomics.notify(gate, 0);
          if (Atomics.load(gate, 0) < 2 && Atomics.wait(gate, 0, 1, 5_000) === "timed-out")
            throw Error("Concurrent connection did not start.");
          parentPort.postMessage(await store.consumeAttempt(...workerData.args));
        } finally {
          store.close();
        }
      })().catch((error) => { throw error; });
    `,
    { eval: true, workerData: { moduleUrl, databasePath, args, gate } },
  );
  return new Promise((resolve, reject) => {
    worker.once("message", resolve);
    worker.once("error", reject);
    worker.once("exit", (code) => {
      if (code !== 0) reject(new Error("Consume worker failed."));
    });
  });
}

const cleanups = [];

test.describe("SQLite wallet backup store", () => {
  test.afterEach(() => {
    for (const cleanup of cleanups.splice(0).reverse()) cleanup();
  });

  function databasePath() {
    const folder = mkdtempSync(join(tmpdir(), "wallet-backup-test-"));
    cleanups.push(() => rmSync(folder, { recursive: true, force: true }));
    return join(folder, "backup.sqlite");
  }

  backupStoreContract(() => {
    const path = databasePath();
    migrateSQLiteWalletBackup(path, migration);
    const open = () => {
      const connection = openSQLiteWalletBackup(path);
      cleanups.push(() => connection.close());
      return connection;
    };
    const store = open();
    const second = open();
    return {
      store,
      second,
      reopen: () => {
        store.close();
        second.close();
        return open();
      },
      consumeConcurrently: (...args) => {
        const gate = new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT);
        return Promise.all([consumeWorker(path, args, gate), consumeWorker(path, args, gate)]);
      },
      failRecordWrite: (action = "INSERT") => {
        const db = new DatabaseSync(path);
        const failure = action === "INSERT" ? "IGNORE" : "ABORT, 'forced write failure'";
        try {
          db.exec(`CREATE TRIGGER broken_record BEFORE ${action} ON wallet_backup_records
            BEGIN SELECT RAISE(${failure}); END`);
        } finally {
          db.close();
        }
        return () => {
          const db = new DatabaseSync(path);
          try {
            db.exec("DROP TRIGGER broken_record");
          } finally {
            db.close();
          }
        };
      },
    };
  });

  test("requires explicit migration, a private location and an explicit deployment scope", () => {
    const path = databasePath();
    const environment = {
      WALLET_BACKUP_STORE: "sqlite",
      WALLET_BACKUP_SQLITE_PATH: path,
      WALLET_BACKUP_DEPLOYMENT_SCOPE: "fixture-one",
    };
    expect(getWalletBackupStore({})).toBeNull();
    expect(() =>
      getWalletBackupStore({ ...environment, WALLET_BACKUP_STORE: "unknown" }),
    ).toThrow();
    expect(() =>
      getWalletBackupStore({ ...environment, WALLET_BACKUP_DEPLOYMENT_SCOPE: "" }),
    ).toThrow();
    expect(() => getWalletBackupStore(environment)).toThrow();
    const empty = new DatabaseSync(path);
    empty.close();
    chmodSync(path, 0o600);
    expect(() => getWalletBackupStore(environment)).toThrow();
    migrateSQLiteWalletBackup(path, migration);
    migrateSQLiteWalletBackup(path, migration);
    const configured = getWalletBackupStore(environment);
    expect(configured?.scope).toBe(scope);
    expect(configured?.chainId).toBe(31337);
    configured?.close();
    const localLaunch = { ...environment, STATIC_WALLET_LOCAL_DEPLOYMENT: "fixture-at-same-port" };
    const generated = getWalletBackupStore(localLaunch);
    expect(generated?.scope).toBe("31337:fixture-at-same-port");
    generated?.close();
    const sepolia = getWalletBackupStore({ ...localLaunch, IS_SEPOLIA_TESTNET: "" });
    expect(sepolia?.scope).toBe("11155111:fixture-one");
    sepolia?.close();
    chmodSync(path, 0o644);
    expect(() => getWalletBackupStore(environment)).toThrow();
  });
});
