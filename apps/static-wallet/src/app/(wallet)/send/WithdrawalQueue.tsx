import { queueStatus, type Queued } from "../../../lib/queue";
import { formatTokenAmount } from "../../../lib/transfer";
import type { SpendingSnapshot } from "./useSpending";

export function WithdrawalQueue({
  snapshot,
  cancel,
  execute,
}: {
  snapshot: SpendingSnapshot;
  cancel: (item: Queued) => Promise<void>;
  execute: (item: Queued) => Promise<void>;
}) {
  return (
    <section aria-label="Withdrawal queue">
      <h2>Withdrawal queue</h2>
      {!snapshot.queue.length && <p>No pending withdrawals.</p>}
      {snapshot.queue.map((item, index) => {
        const status = queueStatus(item, snapshot.now);
        let statusText: string;
        if (status === "expired") {
          statusText = "Expired";
        } else if (status === "waiting") {
          statusText = `Ready in ${item.readyAt - snapshot.now}s`;
        } else {
          statusText = `Ready · expires in ${item.expiresAt - snapshot.now}s`;
        }
        return (
          <article key={item.nonce.toString()}>
            <strong>
              #{String(item.nonce)} · {formatTokenAmount(item.amount)} USDC
            </strong>
            <p className="address">{item.recipient}</p>
            <p>{statusText}</p>
            {index === 0 ? (
              <div className="queue-actions">
                <button disabled={status !== "ready"} onClick={() => void execute(item)}>
                  Execute withdrawal
                </button>
                <button onClick={() => void cancel(item)}>Cancel withdrawal</button>
              </div>
            ) : (
              <p className="small">Available after earlier withdrawals are resolved.</p>
            )}
          </article>
        );
      })}
    </section>
  );
}
