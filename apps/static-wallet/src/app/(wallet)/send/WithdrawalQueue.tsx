import { queueStatus, type Queued } from "../../../lib/queue";
import { formatTokenAmount } from "../../../lib/transfer";
import type { SpendingSnapshot } from "./useSpending";

function withdrawalStatusText(status: ReturnType<typeof queueStatus>, item: Queued, now: bigint) {
  if (status === "expired") return "Expired";
  if (status === "waiting") return `Ready in ${item.readyAt - now}s`;
  return `Ready · expires in ${item.expiresAt - now}s`;
}

function WithdrawalRow({
  item,
  now,
  isHead,
  cancel,
  execute,
}: {
  item: Queued;
  now: bigint;
  isHead: boolean;
  cancel: (item: Queued) => Promise<void>;
  execute: (item: Queued) => Promise<void>;
}) {
  const status = queueStatus(item, now);
  return (
    <article>
      <strong>
        #{String(item.nonce)} · {formatTokenAmount(item.amount)} USDC
      </strong>
      <p className="address">{item.recipient}</p>
      <p>{withdrawalStatusText(status, item, now)}</p>
      {isHead ? (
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
}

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
      {snapshot.queue.map((item, index) => (
        <WithdrawalRow
          key={item.nonce.toString()}
          item={item}
          now={snapshot.now}
          isHead={index === 0}
          cancel={cancel}
          execute={execute}
        />
      ))}
    </section>
  );
}
