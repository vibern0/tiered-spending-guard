import {
  KEY,
  parseRecord,
  same,
  walletStorageKey,
  type Manifest,
  type WalletRecord,
} from "../lib/model";
import { backupRecord } from "../lib/session";
import { validRevision } from "../lib/walletBackup";
import type { Wallet } from "../lib/wallet";

type SlotSession = { id: string; slot: string; safe: string; primaryId: string; revision?: number };
type SlotRecord = WalletRecord & { walletSession?: SlotSession };
const changed = "Wallet changed in another tab. Reload this page.";
const ambiguous =
  "Legacy wallet data is ambiguous. Keep the saved wallet and resolve the conflict.";

function walletIdentity(record: WalletRecord) {
  const { chainId, safe, salt, initializer, primary } = backupRecord(record);
  return JSON.stringify({ chainId, safe, salt, initializer, primary });
}

export function walletStorage(manifest: Manifest) {
  // Preserve the second Sepolia slot for users who already created it.
  const second = walletStorageKey(manifest, true);
  const key = localStorage.getItem(second) !== null ? second : walletStorageKey(manifest, false);
  let sessionId: string | undefined;

  function readSlot() {
    const raw = localStorage.getItem(key);
    if (raw === null) return null;
    const parsed: SlotRecord | null = parseRecord(raw);
    if (!parsed || parsed.chainId !== manifest.chainId)
      throw Error("Saved wallet metadata is invalid.");
    const { walletSession: session, ...record } = parsed;
    if (
      session !== undefined &&
      (!session ||
        typeof session.id !== "string" ||
        !session.id ||
        session.slot !== key ||
        !same(session.safe, record.safe) ||
        session.primaryId !== record.primary.id ||
        (session.revision !== undefined && !validRevision(session.revision)))
    )
      throw Error("Saved wallet backup revision does not match this wallet slot.");
    return { record, session };
  }

  function assertCurrent() {
    const current = readSlot();
    if (current?.session?.id !== sessionId || (current && !current.session)) throw Error(changed);
    return current;
  }

  function watch(event: StorageEvent) {
    if (event.storageArea !== localStorage || (event.key !== key && event.key !== null)) return;
    try {
      assertCurrent();
    } catch {
      location.reload();
    }
  }

  function persist(record: WalletRecord, revision?: number, id = crypto.randomUUID()) {
    const walletSession: SlotSession = {
      id,
      slot: key,
      safe: record.safe,
      primaryId: record.primary.id,
      revision,
    };
    localStorage.setItem(key, JSON.stringify({ ...record, walletSession }));
    sessionId = id;
  }

  async function restore(wallet: Wallet) {
    const current = readSlot();
    if (current) {
      if (current.session) sessionId = current.session.id;
      else persist(current.record);
      return current.record;
    }
    if (manifest.chainId !== 31337) return null;
    const raw = localStorage.getItem(KEY);
    if (raw === null) return null;
    const legacy = parseRecord(raw);
    if (!legacy)
      throw Error("Saved wallet metadata is invalid. Refusing to create a second wallet.");
    if (legacy.chainId !== manifest.chainId) return null;
    if (legacy.pending)
      throw Error(
        "Resolve the pending operation in the previous wallet before using this local chain.",
      );
    rejectCompetingAlias(legacy);
    await wallet.validateRecord(legacy);
    if (localStorage.getItem(key) !== null || localStorage.getItem(KEY) !== raw)
      throw Error(changed);
    const record = backupRecord(legacy);
    persist(record);
    return record;
  }

  function rejectCompetingAlias(legacy: WalletRecord) {
    for (const other of Object.keys(localStorage)) {
      if (other === key || !other.startsWith(KEY + ":")) continue;
      const record = parseRecord(localStorage.getItem(other));
      if (record?.chainId === legacy.chainId && same(record.safe, legacy.safe))
        throw Error(ambiguous);
    }
  }

  function snapshot() {
    return {
      slot: localStorage.getItem(key),
      alias: manifest.chainId === 31337 ? localStorage.getItem(KEY) : null,
    };
  }

  function assertSnapshot(previous: ReturnType<typeof snapshot>) {
    const current = snapshot();
    if (current.slot !== previous.slot || current.alias !== previous.alias) throw Error(changed);
  }

  async function logoutSnapshot(wallet: Wallet, record: WalletRecord) {
    const previous = snapshot();
    let removeAlias = false;
    if (previous.alias !== null) {
      const legacy = parseRecord(previous.alias);
      if (!legacy) throw Error(ambiguous);
      if (legacy.chainId === record.chainId && same(legacy.safe, record.safe)) {
        if (legacy.pending || walletIdentity(legacy) !== walletIdentity(record))
          throw Error(ambiguous);
        rejectCompetingAlias(legacy);
        await wallet.validateRecord(legacy);
        removeAlias = true;
      }
    }
    assertSnapshot(previous);
    return {
      revision: assertCurrent()?.session?.revision,
      clear() {
        assertSnapshot(previous);
        if (removeAlias) {
          rejectCompetingAlias(record);
          localStorage.removeItem(KEY);
        }
        wallet.clearVerification(record);
        localStorage.removeItem(key);
        sessionId = undefined;
      },
    };
  }

  function write(record: WalletRecord, revision?: number) {
    const current = assertCurrent();
    if (
      current &&
      (!same(current.record.safe, record.safe) || current.record.primary.id !== record.primary.id)
    )
      throw Error(changed);
    persist(record, revision ?? current?.session?.revision, current?.session?.id);
  }

  return {
    read: () => assertCurrent()?.record ?? null,
    restore,
    write,
    watch,
    snapshot,
    assertSnapshot,
    logoutSnapshot,
  };
}
