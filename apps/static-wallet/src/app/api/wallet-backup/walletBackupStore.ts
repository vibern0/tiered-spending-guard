import type { WalletRecord } from "../../../lib/model";

export type BackupRecord = Omit<WalletRecord, "pending">;
export type BackupRecordWithRevision = { record: BackupRecord; revision: number };

export type BackupAttempt = {
  id: string;
  scope: string;
  origin: string;
  rpId: string;
  challenge: string;
  createdAt: number;
  expiresAt: number;
} & ({ purpose: "save"; record: BackupRecord; expectedRevision?: number } | { purpose: "restore" });

export type CredentialLookup = {
  rpId: string;
  credentialId: string;
  userHandle: string;
};
export type VerifiedCredential = CredentialLookup & {
  publicKey: BackupRecord["primary"]["publicKey"];
  counter: number;
  deviceType: "singleDevice" | "multiDevice";
  backedUp: boolean;
};
export type StoredCredential = VerifiedCredential & { revision: number };

type VerifiedCommit = {
  scope: string;
  now: number;
  credential: VerifiedCredential;
};

export type SaveBackup = VerifiedCommit & {
  priorCredential: StoredCredential | null;
  record: BackupRecord;
  expectedRevision?: number;
};

export type RestoreBackup = VerifiedCommit & { priorCredential: StoredCredential };

/** Callers verify the consumed assertion and use the exact credential state observed before verification. */
export interface WalletBackupStore {
  /** Returns false when all outstanding attempt slots are occupied. */
  putAttempt(attempt: BackupAttempt): Promise<boolean>;
  consumeAttempt(id: string, scope: string, now: number): Promise<BackupAttempt | null>;
  findCredential(lookup: CredentialLookup): Promise<StoredCredential | null>;
  /** Returns null on an authorization or revision conflict. Storage errors throw. */
  commitSave(input: SaveBackup): Promise<number | null>;
  commitRestore(input: RestoreBackup): Promise<BackupRecordWithRevision[] | null>;
  pruneExpiredAttempts(now: number): Promise<void>;
}
