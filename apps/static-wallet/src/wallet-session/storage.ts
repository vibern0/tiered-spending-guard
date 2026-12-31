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
  const legacyKeys = manifest.chainId === 31337 ? [KEY + ":" + manifest.rpcUrl, KEY] : [];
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
    const previous = snapshot();
    let candidate: WalletRecord | undefined;
    for (const raw of previous.aliases) {
      const legacy = readLegacy(raw);
      if (!legacy) continue;
      if (candidate && same(candidate.safe, legacy.safe)) {
        verifyAlias(candidate, legacy);
        continue;
      }
      const code = await wallet.client.getCode({ address: legacy.safe });
      if (!code || code === "0x") continue;
      if (candidate) throw Error(ambiguous);
      await proveLegacyWallet(wallet, legacy);
      rejectCompetingAlias(legacy);
      candidate = legacy;
    }
    assertSnapshot(previous);
    if (!candidate) return null;
    const record = backupRecord(candidate);
    persist(record);
    return record;
  }

  function readLegacy(raw: string | null) {
    if (raw === null) return null;
    const record = parseRecord(raw);
    if (!record) throw Error(ambiguous);
    return record.chainId === manifest.chainId ? record : null;
  }

  function verifyAlias(record: WalletRecord, legacy: WalletRecord) {
    if (legacy.pending || walletIdentity(legacy) !== walletIdentity(record)) throw Error(ambiguous);
  }

  async function proveLegacyWallet(wallet: Wallet, record: WalletRecord) {
    if (record.pending)
      throw Error(
        "Resolve the pending operation in the previous wallet before using this local chain.",
      );
    // Inspect never reconciles or submits operations for this pending-free record.
    const state = await wallet.inspect(backupRecord(record));
    if (state !== "ordinary" && state !== "enabled") throw Error(ambiguous);
  }

  function rejectCompetingAlias(legacy: WalletRecord) {
    for (const other of Object.keys(localStorage)) {
      if (other === key || legacyKeys.includes(other) || !other.startsWith(KEY + ":")) continue;
      const record = parseRecord(localStorage.getItem(other));
      if (record?.chainId === legacy.chainId && same(record.safe, legacy.safe))
        throw Error(ambiguous);
    }
  }

  function snapshot() {
    return {
      slot: localStorage.getItem(key),
      aliases: legacyKeys.map((legacy) => localStorage.getItem(legacy)),
    };
  }

  function assertSnapshot(previous: ReturnType<typeof snapshot>) {
    if (
      localStorage.getItem(key) !== previous.slot ||
      legacyKeys.some((legacy, index) => localStorage.getItem(legacy) !== previous.aliases[index])
    )
      throw Error(changed);
  }

  async function logoutSnapshot(wallet: Wallet, record: WalletRecord) {
    const previous = snapshot();
    const matchingAliases = legacyKeys.filter((_, index) => {
      const legacy = readLegacy(previous.aliases[index]);
      if (!legacy || !same(legacy.safe, record.safe)) return false;
      verifyAlias(record, legacy);
      return true;
    });
    if (matchingAliases.length) {
      rejectCompetingAlias(record);
      await proveLegacyWallet(wallet, record);
    }
    assertSnapshot(previous);
    return {
      revision: assertCurrent()?.session?.revision,
      clear() {
        assertSnapshot(previous);
        if (matchingAliases.length) rejectCompetingAlias(record);
        for (const alias of matchingAliases) localStorage.removeItem(alias);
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
