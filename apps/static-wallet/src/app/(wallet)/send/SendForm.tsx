import { useState } from "react";
import { recipientError, same } from "../../../lib/model";
import { tokenAmount, transferTier } from "../../../lib/transfer";
import type { WalletRecord } from "../../../lib/wallet";
import type { SpendingSnapshot } from "./useSpending";

type Tier = ReturnType<typeof transferTier>;

export function SendForm({
  record,
  defaultRecipient,
  snapshot,
  disabled,
  send,
}: {
  record: WalletRecord;
  defaultRecipient: string;
  snapshot: SpendingSnapshot | undefined;
  disabled: boolean;
  send: (review: { recipient: string; amount: string; reviewedTier: Tier }) => Promise<void>;
}) {
  const [recipient, setRecipient] = useState(defaultRecipient);
  const [amount, setAmount] = useState("1");
  const approved = record.recipients ?? [];
  let tier: Tier | undefined;
  if (snapshot) {
    try {
      tier = transferTier(tokenAmount(amount), snapshot);
    } catch {
      /* Incomplete amount while typing. */
    }
  }
  const index = approved.findIndex((address) => same(address, recipient));
  const readyAt = snapshot?.readyAt[index];
  let sendProblem = recipientError(recipient, record.safe);
  if (!sendProblem && tier === "delayed") {
    if (index < 0) {
      sendProblem = "Choose an approved withdrawal address from Settings.";
    } else if (snapshot && (!readyAt || snapshot.now < readyAt)) {
      const availableAt = readyAt
        ? new Date(Number(readyAt) * 1000).toLocaleString()
        : "after verification";
      sendProblem = `Delayed withdrawals require 24 hours of approval. Available ${availableAt}.`;
    }
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!disabled && tier && !sendProblem) void send({ recipient, amount, reviewedTier: tier });
      }}
    >
      <label>
        Recipient
        <input
          required
          list="withdrawal-addresses"
          value={recipient}
          readOnly={disabled}
          onChange={(event) => setRecipient(event.target.value.trim())}
        />
      </label>
      <datalist id="withdrawal-addresses">
        {approved.map((address) => (
          <option key={address} value={address} />
        ))}
      </datalist>
      <label>
        Amount (USDC)
        <input
          required
          inputMode="decimal"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
        />
      </label>
      {tier === "base" && <p>Requires one passkey.</p>}
      {tier === "step-up" && <p>Requires both passkeys.</p>}
      {tier === "delayed" && (
        <p>Both passkeys will queue the full amount. You can execute it after 120 seconds.</p>
      )}
      {sendProblem && <p role="alert">{sendProblem}</p>}
      <button disabled={disabled || !tier || !!sendProblem}>
        {tier === "delayed" ? "Queue USDC" : "Send USDC"}
      </button>
    </form>
  );
}
