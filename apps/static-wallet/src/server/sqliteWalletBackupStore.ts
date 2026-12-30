import { existsSync, lstatSync, openSync, closeSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";
import type {
  BackupAttempt,
  BackupRecord,
  BackupRecordWithRevision,
  RestoreBackup,
  SaveBackup,
  StoredCredential,
  WalletBackupStore,
} from "./walletBackupStore";

const schemaVersion = 1;
const attemptLifetime = 300_000;
const maxAttempts = 256;

/** Require an owner-only directory outside the application checkout. Reject file links. */
function privateDatabasePath(path: string, create: boolean) {
  if (!isAbsolute(path) || !basename(path)) throw Error("Invalid wallet backup database location.");
  const directory = realpathSync(dirname(path));
  let checkout = realpathSync(process.cwd());
  for (let parent = checkout; ; parent = dirname(parent)) {
    if (existsSync(join(parent, ".git")) || existsSync(join(parent, "pnpm-workspace.yaml"))) {
      checkout = parent;
      break;
    }
    if (dirname(parent) === parent) break;
  }
  const location = relative(checkout, directory);
  if (!location || (!isAbsolute(location) && location !== ".." && !location.startsWith(".." + sep)))
    throw Error("Wallet backup database must be outside the application checkout.");

  const folder = lstatSync(directory);
  const uid = process.getuid?.();
  if (!folder.isDirectory() || (folder.mode & 0o077) !== 0 || folder.uid !== uid)
    throw Error("Wallet backup database directory must be private.");

  const database = join(directory, basename(path));
  let file = lstatSync(database, { throwIfNoEntry: false });
  if (!file && create) {
    closeSync(openSync(database, "wx", 0o600));
    file = lstatSync(database);
  }
  if (!file?.isFile() || (file.mode & 0o077) !== 0 || file.uid !== uid || file.nlink !== 1)
    throw Error("Wallet backup database file is unavailable or not private.");
  return database;
}

function openDatabase(path: string, create: boolean) {
  const db = new DatabaseSync(privateDatabasePath(path, create), { timeout: 500 });
  try {
    db.exec("PRAGMA synchronous = FULL; PRAGMA trusted_schema = OFF");
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

function transaction<T>(db: DatabaseSync, run: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = run();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function assertSchema(db: DatabaseSync) {
  const versions = db.prepare("SELECT version FROM wallet_backup_migrations").all();
  if (versions.length !== 1 || versions[0].version !== schemaVersion)
    throw Error("Wallet backup database requires migration.");
  db.prepare("SELECT id, scope, expires_at, attempt_json FROM wallet_backup_attempts LIMIT 0");
  db.prepare(`SELECT rp_id, credential_id, user_handle, public_key, counter, device_type,
                    backed_up, revision, created_at, updated_at
             FROM wallet_backup_credentials LIMIT 0`);
  db.prepare(`SELECT scope, rp_id, credential_id, safe, record_json, revision, created_at, updated_at
             FROM wallet_backup_records LIMIT 0`);
}

/** Applies the versioned schema explicitly to a dedicated database, never from a request. */
export function migrateSQLiteWalletBackup(path: string, migration: string) {
  const db = openDatabase(path, true);
  try {
    transaction(db, () => {
      const existing = db
        .prepare("SELECT 1 FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%'")
        .get();
      if (!existing) db.exec(migration);
      assertSchema(db);
    });
  } finally {
    db.close();
  }
}

function canonicalRecordSetup(record: BackupRecord) {
  return {
    version: record.version,
    chainId: record.chainId,
    safe: record.safe.toLowerCase() as BackupRecord["safe"],
    salt: record.salt.toLowerCase() as BackupRecord["salt"],
    initializer: record.initializer.toLowerCase() as BackupRecord["initializer"],
    primary: canonicalCredential(record.primary),
  };
}

function canonicalCredential({ id, publicKey, signer }: BackupRecord["primary"]) {
  return {
    id,
    publicKey: publicKey.toLowerCase() as typeof publicKey,
    signer: signer.toLowerCase() as typeof signer,
  };
}

function canonicalRecord(record: BackupRecord): BackupRecord {
  return {
    ...canonicalRecordSetup(record),
    secondary: record.secondary && canonicalCredential(record.secondary),
    recipients: record.recipients?.map((address) => address.toLowerCase() as typeof address),
  };
}

function decodeRecord(row: Record<string, SQLOutputValue>): BackupRecordWithRevision {
  return {
    record: JSON.parse(row.record_json as string) as BackupRecord,
    revision: row.revision as number,
  };
}

function assertScope(scope: string, chainId?: BackupRecord["chainId"]) {
  if (
    !/^(31337|11155111):[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(scope) ||
    (chainId !== undefined && !scope.startsWith(chainId + ":"))
  )
    throw Error("Invalid wallet backup deployment scope.");
}

export function openSQLiteWalletBackup(path: string): WalletBackupStore & { close(): void } {
  const db = openDatabase(path, false);
  try {
    assertSchema(db);
  } catch (error) {
    db.close();
    throw error;
  }
  let closed = false;

  function commitCredential({ credential, priorCredential, now }: SaveBackup | RestoreBackup) {
    const { rpId, credentialId, userHandle, publicKey, counter, deviceType, backedUp } = credential;
    const key = publicKey.toLowerCase();
    if (!priorCredential) {
      return (
        db
          .prepare(
            `INSERT INTO wallet_backup_credentials
        (rp_id, credential_id, user_handle, public_key, counter, device_type, backed_up, revision,
         created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
        ON CONFLICT (rp_id, credential_id) DO NOTHING`,
          )
          .run(rpId, credentialId, userHandle, key, counter, deviceType, Number(backedUp), now, now)
          .changes === 1
      );
    }
    if (
      priorCredential.rpId !== rpId ||
      priorCredential.credentialId !== credentialId ||
      priorCredential.userHandle !== userHandle ||
      priorCredential.publicKey !== key ||
      priorCredential.deviceType !== deviceType
    )
      return false;
    return (
      db
        .prepare(
          `UPDATE wallet_backup_credentials
      SET counter = ?, backed_up = ?, revision = revision + 1, updated_at = ?
      WHERE rp_id = ? AND credential_id = ? AND user_handle = ? AND public_key = ?
        AND device_type = ? AND revision = ? AND counter = ? AND backed_up = ?`,
        )
        .run(
          counter,
          Number(backedUp),
          now,
          rpId,
          credentialId,
          userHandle,
          key,
          deviceType,
          priorCredential.revision,
          priorCredential.counter,
          Number(priorCredential.backedUp),
        ).changes === 1
    );
  }

  return {
    close() {
      if (closed) return;
      db.close();
      closed = true;
    },
    async putAttempt(attempt) {
      assertScope(attempt.scope, attempt.purpose === "save" ? attempt.record.chainId : undefined);
      if (attempt.expiresAt !== attempt.createdAt + attemptLifetime)
        throw Error("Invalid wallet backup attempt expiry.");
      const envelope = {
        id: attempt.id,
        scope: attempt.scope,
        origin: attempt.origin,
        rpId: attempt.rpId,
        challenge: attempt.challenge,
        createdAt: attempt.createdAt,
        expiresAt: attempt.expiresAt,
        purpose: attempt.purpose,
        ...(attempt.purpose === "save" && {
          record: canonicalRecord(attempt.record),
          expectedRevision: attempt.expectedRevision,
        }),
      };
      return (
        db
          .prepare(
            `INSERT INTO wallet_backup_attempts (id, scope, expires_at, attempt_json)
        SELECT ?, ?, ?, ? WHERE
        (SELECT COUNT(*) FROM wallet_backup_attempts WHERE expires_at > ?) < ?`,
          )
          .run(
            attempt.id,
            attempt.scope,
            attempt.expiresAt,
            JSON.stringify(envelope),
            attempt.createdAt,
            maxAttempts,
          ).changes === 1
      );
    },
    async consumeAttempt(id, scope, now) {
      assertScope(scope);
      const [row] = db
        .prepare(
          `DELETE FROM wallet_backup_attempts
        WHERE id = ? AND scope = ? AND expires_at > ? RETURNING attempt_json`,
        )
        .all(id, scope, now);
      return row ? (JSON.parse(row.attempt_json as string) as BackupAttempt) : null;
    },
    async findCredential({ rpId, credentialId, userHandle }) {
      const row = db
        .prepare(
          `SELECT public_key, counter, device_type, backed_up, revision
        FROM wallet_backup_credentials
        WHERE rp_id = ? AND credential_id = ? AND user_handle = ?`,
        )
        .get(rpId, credentialId, userHandle);
      if (!row) return null;
      return {
        rpId,
        credentialId,
        userHandle,
        publicKey: row.public_key as StoredCredential["publicKey"],
        counter: row.counter as number,
        deviceType: row.device_type as StoredCredential["deviceType"],
        backedUp: row.backed_up === 1,
        revision: row.revision as number,
      };
    },
    async commitSave(input) {
      const { scope, credential, expectedRevision, now } = input;
      const record = canonicalRecord(input.record);
      assertScope(scope, record.chainId);
      if (
        record.primary.id !== credential.credentialId ||
        record.primary.publicKey !== credential.publicKey.toLowerCase()
      )
        return null;

      return transaction(db, () => {
        const key = [scope, credential.rpId, credential.credentialId, record.safe];
        const row = db
          .prepare(
            `SELECT record_json, revision FROM wallet_backup_records
          WHERE scope = ? AND rp_id = ? AND credential_id = ? AND safe = ?`,
          )
          .get(...key);
        const serialized = JSON.stringify(record);
        const existing = row && decodeRecord(row);
        const exact = row?.record_json === serialized;
        if (
          existing &&
          JSON.stringify(canonicalRecordSetup(existing.record)) !==
            JSON.stringify(canonicalRecordSetup(record))
        )
          return null;
        if (!exact && existing?.revision !== expectedRevision) return null;
        if (!commitCredential(input)) return null;
        if (exact && existing) return existing.revision;

        if (!existing) {
          const result = db
            .prepare(
              `INSERT INTO wallet_backup_records
            (scope, rp_id, credential_id, safe, record_json, revision, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
            )
            .run(...key, serialized, now, now);
          if (result.changes !== 1) throw Error("Wallet backup record did not insert.");
          return 1;
        }
        const result = db
          .prepare(
            `UPDATE wallet_backup_records SET
          record_json = ?, revision = revision + 1, updated_at = ?
          WHERE scope = ? AND rp_id = ? AND credential_id = ? AND safe = ? AND revision = ?`,
          )
          .run(serialized, now, ...key, existing.revision);
        if (result.changes !== 1) throw Error("Wallet backup revision changed during commit.");
        return existing.revision + 1;
      });
    },
    async commitRestore(input) {
      const { scope, credential } = input;
      assertScope(scope);
      return transaction(db, () => {
        if (!input.priorCredential || !commitCredential(input)) return null;
        return db
          .prepare(
            `SELECT record_json, revision FROM wallet_backup_records
          WHERE scope = ? AND rp_id = ? AND credential_id = ? ORDER BY safe`,
          )
          .all(scope, credential.rpId, credential.credentialId)
          .map(decodeRecord);
      });
    },
    async pruneExpiredAttempts(now) {
      db.prepare("DELETE FROM wallet_backup_attempts WHERE expires_at <= ?").run(now);
    },
  };
}
