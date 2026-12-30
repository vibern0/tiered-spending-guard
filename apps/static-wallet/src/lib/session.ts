import { KEY, parseRecord, type Credential, type WalletRecord } from "./model";

/**
 * Validates an exported or imported wallet, rejects pending operations, and projects backup fields.
 */
function checkedRecord(value: unknown): WalletRecord {
  const record = parseRecord(JSON.stringify(value));
  if (!record)
    throw Error("Invalid wallet data. Keep the original file and check the selected wallet.");
  if (record.pending) throw Error("Resolve pending operations before logging out or connecting.");
  /** Keeps only the credential ID, public key, and signer address for the reconnect file. */
  const credential = ({ id, publicKey, signer }: Credential) => ({ id, publicKey, signer });
  const { version, chainId, safe, salt, initializer, primary, secondary, recipients } = record;
  return {
    version,
    chainId,
    safe,
    salt,
    initializer,
    primary: credential(primary),
    secondary: secondary && credential(secondary),
    recipients,
  };
}

/** Serializes saved wallet records in storage-key order into a hostname-bound reconnect file. */
export function reconnectFile() {
  const wallets = Object.keys(localStorage)
    .filter((key) => key === KEY || key.startsWith(KEY + ":"))
    .sort()
    .map((key) => checkedRecord(JSON.parse(localStorage.getItem(key)!)));
  if (!wallets.length) throw Error("No saved wallets. Refresh this page.");
  return JSON.stringify({ format: "one-vault-v1", hostname: location.hostname, wallets });
}

/**
 * Validates a reconnect file for the current hostname and returns records for the selected chain.
 */
export function readReconnectFile(text: string, chainId: number) {
  const file = JSON.parse(text);
  if (
    file?.format !== "one-vault-v1" ||
    file.hostname !== location.hostname ||
    !Array.isArray(file.wallets)
  )
    throw Error("Choose a One vault reconnect file for this site.");
  const wallets = file.wallets
    .map(checkedRecord)
    .filter((r: WalletRecord) => r.chainId === chainId) as WalletRecord[];
  if (!wallets.length) throw Error("No wallet for the selected network in this file.");
  return wallets;
}

/**
 * Checks that the backup still matches saved wallets, calls the logout endpoint, and clears browser data.
 * Reloads the current page with Sepolia selection preserved when present.
 */
export async function clearSiteData(backup: string) {
  if (backup !== reconnectFile())
    throw Error("Wallet data changed. Download an updated reconnect file.");
  const response = await fetch("/api/logout", { method: "POST", cache: "no-store" });
  if (response.status !== 204) throw Error("Could not clear site data. Try again.");
  // Explicitly clear the app stores for browsers without Clear-Site-Data support.
  // Some browsers clear storage without dispatching a storage event to other tabs.
  localStorage.setItem("one-vault:logout", "1");
  localStorage.clear();
  sessionStorage.clear();
  for (const cookie of document.cookie.split(";")) {
    const name = cookie.split("=")[0].trim();
    if (name) document.cookie = name + "=; Max-Age=0; Path=/";
  }
  location.replace(
    location.pathname +
      (new URLSearchParams(location.search).get("network") === "sepolia" ? "?network=sepolia" : ""),
  );
}
