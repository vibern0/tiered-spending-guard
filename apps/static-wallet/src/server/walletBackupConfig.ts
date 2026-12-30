import { openSQLiteWalletBackup } from "./sqliteWalletBackupStore";
import type { WalletBackupStore } from "./walletBackupStore";
import { isSepoliaWallet } from "./walletNetwork";

/** Selects the connector and deployment scope from server configuration only. */
export function getWalletBackupStore(env = process.env): {
  store: WalletBackupStore;
  scope: string;
  chainId: 31337 | 11155111;
  close(): void;
} | null {
  if (env.WALLET_BACKUP_STORE === undefined) return null;
  if (env.WALLET_BACKUP_STORE !== "sqlite") throw Error("Unsupported wallet backup connector.");
  const deployment = env.WALLET_BACKUP_DEPLOYMENT_SCOPE;
  const path = env.WALLET_BACKUP_SQLITE_PATH;
  if (!path || !deployment || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(deployment))
    throw Error("Wallet backup database location and deployment scope are required.");

  const chainId = isSepoliaWallet(env) ? 11155111 : 31337;
  const store = openSQLiteWalletBackup(path);
  return { store, scope: chainId + ":" + deployment, chainId, close: () => store.close() };
}
