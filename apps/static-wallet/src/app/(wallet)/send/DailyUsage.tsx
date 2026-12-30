import { formatTokenAmount } from "../../../lib/transfer";
import type { SpendingSnapshot } from "./useSpending";

export function DailyUsage({ snapshot }: { snapshot: SpendingSnapshot }) {
  return (
    <section aria-label="Daily usage">
      <h2>Daily usage</h2>
      <dl className="usage">
        <div>
          <dt>One-passkey threshold</dt>
          <dd>{formatTokenAmount(snapshot.onePasskey)} / 10 USDC</dd>
        </div>
        <div>
          <dt>Total instant spending</dt>
          <dd>{formatTokenAmount(snapshot.combined)} / 30 USDC</dd>
        </div>
        <div>
          <dt>Delayed withdrawals executed</dt>
          <dd>{formatTokenAmount(snapshot.delayed)} USDC</dd>
        </div>
      </dl>
      <p className="small">
        Resets at 00:00 UTC. Queued withdrawals do not use the instant allowance.
      </p>
    </section>
  );
}
