import { useState } from "react";
import { recipientError, same } from "../../../lib/model";
import { tokenAmount, transferTier } from "../../../lib/transfer";
import type { WalletRecord } from "../../../lib/wallet";
import type { SpendingSnapshot } from "./useSpending";

type Tier = ReturnType<typeof transferTier>;

const tierRequirements: Record<Tier, string> = {
  base: "Requires one passkey.",
  "step-up": "Requires both passkeys.",
  delayed: "Both passkeys will queue the full amount. You can execute it after 120 seconds.",
};

type SendFormProps = {
  record: WalletRecord;
  defaultRecipient: string;
  snapshot: SpendingSnapshot | undefined;
  disabled: boolean;
  send: (review: { recipient: string; amount: string; reviewedTier: Tier }) => Promise<void>;
};

function RecipientField({
  recipient,
  approved,
  disabled,
  onChange,
}: {
  recipient: string;
  approved: string[];
  disabled: boolean;
  onChange: (address: string) => void;
}) {
  return (
    <>
      <label>
        Recipient
        <input
          required
          list="withdrawal-addresses"
          value={recipient}
          readOnly={disabled}
          onChange={(event) => onChange(event.target.value.trim())}
        />
      </label>
      <datalist id="withdrawal-addresses">
        {approved.map((address) => (
          <option key={address} value={address} />
        ))}
      </datalist>
    </>
  );
}

function reviewTier(amount: string, snapshot: SpendingSnapshot | undefined) {
  if (!snapshot) return;
  try {
    return transferTier(tokenAmount(amount), snapshot);
  } catch {
    // Amount may be incomplete while typing.
    return;
  }
}

function reviewRecipient(
  recipient: string,
  safe: WalletRecord["safe"],
  approved: string[],
  tier: Tier | undefined,
  snapshot: SpendingSnapshot | undefined,
) {
  const problem = recipientError(recipient, safe);
  if (problem || tier !== "delayed") return problem;
  const index = approved.findIndex((address) => same(address, recipient));
  if (index < 0) return "Choose an approved withdrawal address from Settings.";
  if (!snapshot) return problem;
  const readyAt = snapshot.readyAt[index];
  if (readyAt && snapshot.now >= readyAt) return problem;
  const availableAt = readyAt
    ? new Date(Number(readyAt) * 1000).toLocaleString()
    : "after verification";
  return `Delayed withdrawals require 24 hours of approval. Available ${availableAt}.`;
}

export function SendForm({ record, defaultRecipient, snapshot, disabled, send }: SendFormProps) {
  const [recipient, setRecipient] = useState(defaultRecipient);
  const [amount, setAmount] = useState("1");
  const approved = record.recipients ?? [];
  const tier = reviewTier(amount, snapshot);
  const sendProblem = reviewRecipient(recipient, record.safe, approved, tier, snapshot);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!disabled && tier && !sendProblem) void send({ recipient, amount, reviewedTier: tier });
      }}
    >
      <RecipientField
        recipient={recipient}
        approved={approved}
        disabled={disabled}
        onChange={setRecipient}
      />
      <label>
        Amount (USDC)
        <input
          required
          inputMode="decimal"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
        />
      </label>
      {tier && <p>{tierRequirements[tier]}</p>}
      {sendProblem && <p role="alert">{sendProblem}</p>}
      <button disabled={disabled || !tier || !!sendProblem}>
        {tier === "delayed" ? "Queue USDC" : "Send USDC"}
      </button>
    </form>
  );
}
