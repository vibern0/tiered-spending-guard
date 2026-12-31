import { validDeployment } from "../../../lib/model";
import { openSQLiteWalletBackup } from "./sqliteWalletBackupStore";
import type { WalletBackupStore } from "./walletBackupStore";
import { isSepoliaWallet } from "../../walletNetwork";

/** Selects the connector and deployment scope from server configuration only. */
export function getWalletBackupStore(env = process.env): {
  store: WalletBackupStore;
  scope: string;
  deployment: string;
  chainId: 31337 | 11155111;
  close(): void;
} | null {
  if (env.WALLET_BACKUP_STORE === undefined) return null;
  if (env.WALLET_BACKUP_STORE !== "sqlite") throw Error("Unsupported wallet backup connector.");
  const chainId = isSepoliaWallet(env) ? 11155111 : 31337;
  const deployment =
    (chainId === 31337 ? env.STATIC_WALLET_LOCAL_DEPLOYMENT : undefined) ??
    env.WALLET_BACKUP_DEPLOYMENT_SCOPE;
  const path = env.WALLET_BACKUP_SQLITE_PATH;
  if (!path || !validDeployment(deployment))
    throw Error("Wallet backup database location and deployment scope are required.");

  const store = openSQLiteWalletBackup(path);
  return {
    store,
    scope: chainId + ":" + deployment,
    deployment,
    chainId,
    close: () => store.close(),
  };
}
