"use client";

import Link from "next/link";
import { useWallet } from "../../../wallet-session/WalletProvider";
import { DailyUsage } from "./DailyUsage";
import { SendForm } from "./SendForm";
import { useSpending } from "./useSpending";
import { WithdrawalQueue } from "./WithdrawalQueue";

function SendUnavailable({ ordinary }: { ordinary: boolean }) {
  return (
    <>
      <h1>Send USDC</h1>
      {ordinary ? (
        <p>
          <Link href="/settings">Enable protected USDC transfers in Settings</Link> before sending.
        </p>
      ) : (
        <p>
          Protected USDC transfers are unavailable. <Link href="/">Go to wallet overview</Link>
        </p>
      )}
    </>
  );
}

export default function SendPage() {
  const { wallet, record, state, busy, send, cancelWithdrawal, executeWithdrawal } = useWallet();
  const enabled = state === "enabled" || state === "preview";
  const active = enabled && !busy && !record?.pending;
  const { snapshot, problem } = useSpending(wallet, record, active);
  if (!record || !enabled) return <SendUnavailable ordinary={state === "ordinary"} />;

  const defaultRecipient = record.recipients?.[0] ?? wallet?.manifest.recipient ?? "";

  return (
    <>
      <h1>Send USDC</h1>
      {snapshot && <DailyUsage snapshot={snapshot} />}
      {active && !snapshot && (
        <p role="status">{problem || "Reading daily usage and withdrawals…"}</p>
      )}
      <SendForm
        key={`${record.safe}:${defaultRecipient}`}
        record={record}
        defaultRecipient={defaultRecipient}
        snapshot={snapshot}
        disabled={!active}
        send={send}
      />
      {snapshot && (
        <WithdrawalQueue
          snapshot={snapshot}
          cancel={cancelWithdrawal}
          execute={executeWithdrawal}
        />
      )}
    </>
  );
}
