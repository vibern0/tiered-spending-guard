import { readFileSync } from "node:fs";
import { migrateSQLiteWalletBackup } from "../src/app/api/wallet-backup/sqliteWalletBackupStore.ts";

const path = process.env.WALLET_BACKUP_SQLITE_PATH;
try {
  if (!path) throw Error("Missing database location.");
  const migration = new URL("../migrations/001_wallet_reconnect.sql", import.meta.url);
  migrateSQLiteWalletBackup(path, readFileSync(migration, "utf8"));
  console.log("Wallet backup database schema is current.");
} catch {
  console.error("Wallet backup migration failed. Check the configured location and permissions.");
  process.exitCode = 1;
}
