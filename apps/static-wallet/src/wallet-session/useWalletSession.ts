import { useEffect, useRef, useState } from "react";
import type { WalletRecord } from "../lib/model";
import type { Wallet } from "../lib/wallet";
import type { WalletBackup } from "../lib/walletBackup";
import type { Queued } from "../lib/queue";
import { walletActions, type ReviewedSend } from "./actions";
import { runWalletAction, type RunWalletAction } from "./runWalletAction";
import {
  startWallet,
  walletError,
  type Network,
  type WalletConnection,
  type WalletStatus,
} from "./startup";

export function useWalletSession(network: Network) {
  const [connection, setConnection] = useState<WalletConnection>();
  const [record, setRecord] = useState<WalletRecord | null>(null);
  const [status, setStatus] = useState<{ state?: WalletStatus; balance?: string }>({});
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState(
    network === "local" ? "Connecting to local research chain…" : "Connecting to Sepolia testnet…",
  );
  const [error, setError] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const running = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let storage: WalletConnection["storage"] | undefined;
    const onSlotChange = (event: StorageEvent) => storage?.watch(event);
    function onRestore(event: PageTransitionEvent) {
      if (event.persisted) location.reload();
    }
    window.addEventListener("pageshow", onRestore);
    window.addEventListener("storage", onSlotChange);

    async function open() {
      try {
        const initial = await startWallet(network, signal, setRecord, setMessage);
        if (signal.aborted) return;
        storage = initial.connection.storage;
        setConnection(initial.connection);
        setRecord(initial.record && { ...initial.record });
        setStatus({ state: initial.state, balance: initial.balance });
        setError(initial.problem ?? "");
      } catch (error) {
        if (!signal.aborted) setError(walletError(error));
      } finally {
        if (!signal.aborted) {
          setBusy(false);
          setMessage("");
        }
      }
    }
    void open();
    return () => {
      controller.abort();
      window.removeEventListener("pageshow", onRestore);
      window.removeEventListener("storage", onSlotChange);
    };
  }, [network]);

  const run: RunWalletAction = async (kind, action) => {
    if (!connection || running.current) return;
    running.current = true;
    setBusy(true);
    setError("");
    setConfirmation("");
    try {
      await runWalletAction(connection, record, kind, action, {
        record: setRecord,
        status: (update) => setStatus((previous) => ({ ...previous, ...update })),
        error: setError,
        confirm: setConfirmation,
      });
    } finally {
      running.current = false;
      setMessage("");
      setBusy(false);
    }
  };

  const wallet: Pick<Wallet, "manifest" | "components" | "client" | "spending"> | undefined =
    connection?.wallet;
  return {
    network,
    wallet,
    record,
    ...status,
    busy,
    message,
    error,
    confirmation,
    createWallet: () => walletActions.createWallet(run),
    reconnect: (
      candidate: WalletBackup | undefined,
      selectWallet: (candidates: WalletBackup[]) => void,
    ) => walletActions.reconnect(run, candidate, selectWallet),
    refresh: () => walletActions.refresh(run),
    enableProtection: (recipients: string[]) => walletActions.enableProtection(run, recipients),
    send: (reviewed: ReviewedSend) => walletActions.send(run, reviewed),
    cancelWithdrawal: (item: Queued) => walletActions.cancelWithdrawal(run, item),
    executeWithdrawal: (item: Queued) => walletActions.executeWithdrawal(run, item),
    logout: () => walletActions.logout(run),
  };
}
