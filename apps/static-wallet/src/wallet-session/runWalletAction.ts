import type { WalletRecord } from "../lib/model";
import type { Wallet } from "../lib/wallet";
import { withOperationLock } from "./operationLock";
import { walletError, type WalletConnection, type WalletStatus } from "./startup";

type ActionKind = "reconnect" | "refresh" | "change" | "logout";
type ActionContext = {
  wallet: Wallet;
  record: WalletRecord | null;
  storage: WalletConnection["storage"];
  setRecord: (record: WalletRecord | null) => void;
  confirm: (message: string) => void;
};
type StatusUpdate = { state?: WalletStatus; balance?: string };
type Action = (context: ActionContext) => Promise<StatusUpdate | void>;
export type RunWalletAction = (kind: ActionKind, action: Action) => Promise<void>;

export async function runWalletAction(
  { wallet, storage }: WalletConnection,
  expected: WalletRecord | null,
  kind: ActionKind,
  act: Action,
  feedback: {
    record: (record: WalletRecord | null) => void;
    status: (status: StatusUpdate) => void;
    error: (message: string) => void;
    confirm: (message: string) => void;
  },
) {
  try {
    await withOperationLock(async () => {
      const current = storage.read();
      if (kind === "reconnect" && current) {
        throw Error("A wallet is already connected. Refresh this page.");
      }
      if (current?.safe !== expected?.safe) {
        throw Error("Wallet changed in another tab. Reload this page.");
      }
      feedback.record(current && { ...current });
      if (kind !== "refresh" && current?.pending) {
        feedback.error("Resolve the pending operation with Refresh onchain status.");
        return;
      }
      try {
        const update = await act({
          wallet,
          record: current,
          storage,
          setRecord: feedback.record,
          confirm: feedback.confirm,
        });
        if (update) feedback.status(update);
      } catch (error) {
        const message = walletError(error);
        feedback.error(message);
        if (kind === "logout") return;
        if (kind === "refresh" || message.startsWith("Provider rate limit")) {
          feedback.status({ state: undefined });
          return;
        }
        try {
          const latest = storage.read();
          feedback.record(latest && { ...latest });
          feedback.status({ state: latest ? await wallet.inspect(latest) : undefined });
        } catch {
          feedback.status({ state: undefined });
        }
      }
    });
  } catch (error) {
    feedback.error(walletError(error));
    feedback.status({ state: undefined, balance: undefined });
  }
}
