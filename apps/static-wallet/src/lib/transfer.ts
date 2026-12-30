import { formatUnits, maxUint256, parseUnits } from "viem";

const decimals = 6;
export const X = parseUnits("10", decimals);
export const Y = parseUnits("30", decimals);

/** Parses positive USDC input into base units, rejecting excess precision and uint256 overflow. */
export function tokenAmount(text: string) {
  if (text.length > 79 || !/^\d+(\.\d{1,6})?$/.test(text))
    throw Error("Enter a positive USDC amount with at most 6 decimal places.");
  const amount = parseUnits(text, decimals);
  if (!amount || amount > maxUint256) throw Error("Invalid USDC amount.");
  return amount;
}

/** Formats USDC base units as a decimal string using six-digit precision. */
export const formatTokenAmount = (amount: bigint) => formatUnits(amount, decimals);

export type Spend = readonly [bigint, bigint, bigint];
/** Returns the UTC day boundary for a Unix timestamp in seconds. */
export const dayStart = (timestamp: bigint) => timestamp - (timestamp % 86400n);

/** Returns current-day instant usage, capping the displayed one-passkey portion at X. */
export function dailyUsage([window, , instantSpent]: Spend, timestamp: bigint) {
  const combined = window === dayStart(timestamp) ? instantSpent : 0n;
  return { onePasskey: combined < X ? combined : X, combined };
}

/**
 * Chooses base, step-up, or delayed from the proposed amount plus today’s combined instant usage.
 */
export function transferTier(amount: bigint, { combined }: { combined: bigint }) {
  const total = combined + amount;
  if (total > Y) return "delayed";
  return total <= X ? "base" : "step-up";
}

/**
 * Returns the next UTC reset, recipient activation, or queue status change, whichever comes first.
 */
export function nextSpendingCheck(
  now: bigint,
  readyAt: bigint[],
  queue: { readyAt: bigint; expiresAt: bigint }[],
) {
  let next = dayStart(now) + 86400n;
  for (const time of [...readyAt, ...queue.flatMap((q) => [q.readyAt, q.expiresAt + 1n])])
    if (time > now && time < next) next = time;
  return next;
}
