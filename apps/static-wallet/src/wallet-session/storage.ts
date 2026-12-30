import { KEY, parseRecord, walletStorageKey, type Manifest, type WalletRecord } from "../lib/model";
import type { Wallet } from "../lib/wallet";

export function walletStorage(manifest: Manifest) {
  // Preserve the second Sepolia slot for users who already created it.
  const second = walletStorageKey(manifest, true);
  const key = localStorage.getItem(second) !== null ? second : walletStorageKey(manifest, false);

  function read() {
    const raw = localStorage.getItem(key);
    const record = parseRecord(raw);
    if (raw !== null && !record) throw Error("Saved wallet metadata is invalid.");
    return record;
  }

  async function restore(wallet: Wallet) {
    if (localStorage.getItem(key) !== null || manifest.chainId !== 31337) return read();
    const raw = localStorage.getItem(KEY);
    if (raw === null) return null;
    const record = parseRecord(raw);
    if (!record)
      throw Error("Saved wallet metadata is invalid. Refusing to create a second wallet.");
    if (record.pending) {
      throw Error(
        "Resolve the pending operation in the previous wallet before using this local chain.",
      );
    }
    await wallet.validateRecord(record);
    localStorage.setItem(key, raw);
    return record;
  }

  function write(record: WalletRecord) {
    localStorage.setItem(key, JSON.stringify(record));
  }

  return { read, restore, write };
}
