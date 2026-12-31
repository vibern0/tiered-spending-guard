import type { WalletRecord } from "../lib/model";
import { verifyReconnect } from "../lib/passkey";
import type { Queued } from "../lib/queue";
import { backupRecord } from "../lib/session";
import { formatTokenAmount, type transferTier } from "../lib/transfer";
import type { Wallet } from "../lib/wallet";
import { restoreWalletBackups, saveWalletBackup, type WalletBackup } from "../lib/walletBackup";
import type { RunWalletAction } from "./runWalletAction";
import { readDisplayBalance } from "./startup";

export type ReviewedSend = {
  recipient: string;
  amount: string;
  reviewedTier: ReturnType<typeof transferTier>;
};

function requireRecord(record: WalletRecord | null) {
  if (!record) throw Error("Connect a wallet first.");
  return record;
}

async function readStatus(wallet: Wallet, record: WalletRecord, refresh = false) {
  const [state, balance] = await wallet.status(record, refresh);
  return { state, balance: formatTokenAmount(balance) };
}

function manageWithdrawal(run: RunWalletAction, item: Queued, action: "cancel" | "execute") {
  return run("change", async ({ wallet, record, confirm }) => {
    const saved = requireRecord(record);
    await wallet.manageWithdrawal(saved, item, action);
    confirm(`Withdrawal #${item.nonce} ${action === "cancel" ? "cancelled" : "executed"}.`);
    return readStatus(wallet, saved);
  });
}

export const walletActions = {
  createWallet: (run: RunWalletAction) =>
    run("change", async ({ wallet, record }) => {
      const saved = record ?? (await wallet.prepare());
      await wallet.create(saved);
      return readStatus(wallet, saved);
    }),

  reconnect: (
    run: RunWalletAction,
    candidate: WalletBackup | undefined,
    selectWallet: (candidates: WalletBackup[]) => void,
  ) =>
    run("reconnect", async ({ wallet, storage, setRecord }) => {
      const snapshot = storage.snapshot();
      if (!candidate) {
        wallet.progress("Choose your original primary passkey.");
        const choices = await restoreWalletBackups(
          wallet.manifest.chainId,
          wallet.manifest.localDeployment,
        );
        if (choices.length > 1) {
          storage.assertSnapshot(snapshot);
          selectWallet(choices);
          return;
        }
        candidate = choices[0];
      }
      const { record, revision } = candidate;
      const state = await wallet.inspect(record);
      if (state === "blocked") throw Error("The wallet does not match the onchain configuration.");
      await verifyReconnect(record.primary);
      storage.assertSnapshot(snapshot);
      storage.write(record, revision);
      setRecord(record);
      return { state, balance: await readDisplayBalance(wallet, record) };
    }),

  refresh: (run: RunWalletAction) =>
    run("refresh", ({ wallet, record }) => readStatus(wallet, requireRecord(record), true)),

  enableProtection: (run: RunWalletAction, recipients: string[]) =>
    run("change", async ({ wallet, record }) => {
      const saved = requireRecord(record);
      await wallet.enable(saved, recipients);
      return readStatus(wallet, saved);
    }),

  send: (run: RunWalletAction, { recipient, amount, reviewedTier }: ReviewedSend) =>
    run("change", async ({ wallet, record, confirm }) => {
      const saved = requireRecord(record);
      const result = await wallet.send(saved, recipient, amount, reviewedTier);
      confirm(`${result === "delayed" ? "Queued" : "Sent"} ${amount} USDC to ${recipient}.`);
      if (wallet.manifest.chainId === 11155111) {
        return { state: "preview", balance: await readDisplayBalance(wallet, saved) };
      }
      return readStatus(wallet, saved);
    }),

  cancelWithdrawal: (run: RunWalletAction, item: Queued) => manageWithdrawal(run, item, "cancel"),
  executeWithdrawal: (run: RunWalletAction, item: Queued) => manageWithdrawal(run, item, "execute"),
  logout: (run: RunWalletAction) =>
    run("logout", async ({ wallet, record, storage, setRecord }) => {
      const active = requireRecord(record);
      const backup = backupRecord(active);
      const snapshot = await storage.logoutSnapshot(wallet, active);
      wallet.progress("Verify your primary passkey to save this wallet.");
      await saveWalletBackup(backup, snapshot.revision, wallet.manifest.localDeployment);
      snapshot.clear();
      setRecord(null);
      return { state: undefined, balance: undefined };
    }),
};
