import { useEffect, useState } from "react";
import { dayStart, nextSpendingCheck } from "../lib/transfer";
import type { Wallet, WalletRecord } from "../lib/wallet";

type Snapshot = Awaited<ReturnType<Wallet["spending"]>> & { now: bigint };
export function useSpending(
  wallet: Wallet | undefined,
  record: WalletRecord | null,
  active: boolean,
) {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [problem, setProblem] = useState("");
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Invalidate the previous wallet's snapshot before polling.
    setSnapshot(undefined);
    setProblem("");
    if (!wallet || !record || !active) return;
    const w = wallet,
      r = record;
    const local = w.manifest.chainId === 31337;
    let components: Awaited<ReturnType<Wallet["components"]>> | undefined;
    let previous = "",
      values: Awaited<ReturnType<Wallet["spending"]>>;
    async function poll() {
      try {
        components ??= await w.components(r);
        if (stopped) return;
        const [block, pending] = await Promise.all([
          w.client.getBlock(),
          local ? w.client.getBlock({ blockTag: "pending" }) : undefined,
        ]);
        if (stopped) return;
        const now = pending?.timestamp ?? block.timestamp;
        const key = `${block.hash}/${dayStart(now)}`;
        if (previous !== key) {
          values = await w.spending(
            r,
            components.guard.address,
            components.delay.address,
            block.number,
            now,
          );
          previous = key;
        }
        if (!stopped) {
          setSnapshot({ ...values, now });
          setProblem("");
          if (!local) {
            const next = nextSpendingCheck(now, values.readyAt, values.queue);
            timer = setTimeout(poll, Math.max(12_000, Number(next - now) * 1000));
          }
        }
      } catch {
        previous = "";
        if (!stopped) {
          setSnapshot(undefined);
          setProblem(
            local
              ? "Could not verify spending and queue data. Retrying…"
              : "Could not verify spending and queue data. Wait a moment, then refresh onchain status.",
          );
        }
      } finally {
        if (local && !stopped) timer = setTimeout(poll, 1500);
      }
    }
    void poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [wallet, record, active]);
  return { snapshot, problem };
}
