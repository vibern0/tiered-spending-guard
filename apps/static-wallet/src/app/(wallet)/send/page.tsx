"use client";

import Link from "next/link";
import { useWallet } from "../../../wallet-session/WalletProvider";
import { DailyUsage } from "./DailyUsage";
import { SendForm } from "./SendForm";
import { useSpending } from "./useSpending";
import { WithdrawalQueue } from "./WithdrawalQueue";

export default function SendPage() {
  const { wallet, record, state, busy, send, cancelWithdrawal, executeWithdrawal } = useWallet();
  const enabled = state === "enabled" || state === "preview";
  const active = enabled && !busy && !record?.pending;
  const { snapshot, problem } = useSpending(wallet, record, active);
  const heading = <h1>Send USDC</h1>;

  if (state === "ordinary") {
    return (
      <>
        {heading}
        <p>
          <Link href="/settings">Enable protected USDC transfers in Settings</Link> before sending.
        </p>
      </>
    );
  }

  if (!record || !enabled) {
    return (
      <>
        {heading}
        <p>
          Protected USDC transfers are unavailable. <Link href="/">Go to wallet overview</Link>
        </p>
      </>
    );
  }

  const defaultRecipient = record.recipients?.[0] ?? wallet?.manifest.recipient ?? "";

  return (
    <>
      {heading}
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
