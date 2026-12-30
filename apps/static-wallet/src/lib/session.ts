import { type Credential, type WalletRecord } from "./model";

export type BackupRecord = Omit<WalletRecord, "pending">;

/** Projects the wallet format allowed in a reconnect backup. */
export function backupRecord(record: WalletRecord): BackupRecord {
  if (record.pending) throw Error("Resolve pending operations before logging out or connecting.");
  const credential = ({ id, publicKey, signer }: Credential) => ({
    id,
    publicKey: publicKey.toLowerCase() as Credential["publicKey"],
    signer: signer.toLowerCase() as Credential["signer"],
  });
  const { version, chainId, safe, salt, initializer, primary, secondary, recipients } = record;
  return {
    version,
    chainId,
    safe: safe.toLowerCase() as BackupRecord["safe"],
    salt: salt.toLowerCase() as BackupRecord["salt"],
    initializer: initializer.toLowerCase() as BackupRecord["initializer"],
    primary: credential(primary),
    secondary: secondary && credential(secondary),
    recipients: recipients?.map((address) => address.toLowerCase() as BackupRecord["safe"]),
  };
}
