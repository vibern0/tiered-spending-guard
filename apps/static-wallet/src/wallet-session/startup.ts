import { Wallet, type Manifest, type WalletRecord, type WalletState } from "../lib/wallet";
import { formatTokenAmount } from "../lib/transfer";
import { withOperationLock } from "./operationLock";
import { walletStorage } from "./storage";

export type Network = "local" | "sepolia";
export type WalletStatus = WalletState | "preview";
export type WalletConnection = { wallet: Wallet; storage: ReturnType<typeof walletStorage> };

async function loadManifest(network: Network, signal: AbortSignal) {
  const local = network === "local";
  const configUrl = local ? "/local.json" : "/api/sepolia/config";
  const response = await fetch(configUrl, { cache: "no-store", signal });
  if (!response.ok) {
    if (local) throw Error("Start the disposable local chain to connect this wallet.");
    const detail = await response.json().catch(() => null);
    throw Error(
      typeof detail?.error === "string" ? detail.error : "Could not load Sepolia settings.",
    );
  }

  const manifest = (await response.json()) as Manifest;
  if (manifest?.chainId !== (local ? 31337 : 11155111)) {
    throw Error("Wallet settings do not match the selected network.");
  }
  if (!local) {
    manifest.rpcUrl = new URL("/api/sepolia/rpc", location.origin).toString();
    manifest.bundlerUrl = manifest.rpcUrl;
  }
  return manifest;
}

// This balance is display-only. A read failure must not mask a confirmed operation.
export async function readDisplayBalance(wallet: Wallet, record: WalletRecord) {
  try {
    return formatTokenAmount(await wallet.tokenBalance(record.safe));
  } catch {
    return undefined;
  }
}

export async function startWallet(
  network: Network,
  signal: AbortSignal,
  onRecord: (record: WalletRecord) => void,
  onProgress: (message: string) => void,
) {
  const manifest = await loadManifest(network, signal);
  return withOperationLock(async () => {
    signal.throwIfAborted();
    const storage = walletStorage(manifest);
    const wallet = new Wallet(
      manifest,
      (record) => {
        storage.write(record);
        if (!signal.aborted) onRecord({ ...record });
      },
      (message) => {
        if (!signal.aborted) onProgress(message);
      },
    );
    const record = await storage.restore(wallet);
    signal.throwIfAborted();
    if (!record && network === "local") await wallet.preflight();

    const connection = { wallet, storage };
    const initial: {
      connection: WalletConnection;
      record: WalletRecord | null;
      state?: WalletStatus;
      balance?: string;
      problem?: string;
    } = { connection, record };
    if (!record) return initial;

    try {
      const [state, balance] = await wallet.open(record);
      initial.state = state;
      if (state === "preview") {
        initial.balance = await readDisplayBalance(wallet, record);
      } else {
        initial.balance = balance === undefined ? undefined : formatTokenAmount(balance);
      }
    } catch (error) {
      initial.problem = walletError(error);
    }
    return initial;
  });
}

export function walletError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  if (/status: 429|rate limit|read limit|too many requests/i.test(message))
    return "Provider rate limit reached. Wait a moment before refreshing.";
  return message;
}
