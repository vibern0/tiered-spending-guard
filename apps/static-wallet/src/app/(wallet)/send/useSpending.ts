import { useEffect, useMemo, useState } from "react";
import { dayStart, nextSpendingCheck } from "../../../lib/transfer";
import type { Wallet, WalletRecord } from "../../../lib/wallet";

export type SpendingSnapshot = Awaited<ReturnType<Wallet["spending"]>> & { now: bigint };
export function useSpending(
  wallet: Pick<Wallet, "manifest" | "components" | "client" | "spending"> | undefined,
  record: WalletRecord | null,
  active: boolean,
) {
  const source = useMemo(
    () => (wallet && record && active ? { wallet, record } : undefined),
    [wallet, record, active],
  );
  const [result, setResult] = useState<{
    source: NonNullable<typeof source>;
    snapshot?: SpendingSnapshot;
    problem?: string;
  }>();
  useEffect(() => {
    if (!source) return;
    const current = source;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const { wallet: w, record: r } = current;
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
          setResult({ source: current, snapshot: { ...values, now } });
          if (!local) {
            const next = nextSpendingCheck(now, values.readyAt, values.queue);
            timer = setTimeout(poll, Math.max(12_000, Number(next - now) * 1000));
          }
        }
      } catch {
        previous = "";
        if (!stopped) {
          setResult({
            source: current,
            problem: local
              ? "Could not verify spending and queue data. Retrying…"
              : "Could not verify spending and queue data. Wait a moment, then refresh onchain status.",
          });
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
  }, [source]);
  // Only render results from the current polling cycle, even before effect cleanup.
  if (!result || result.source !== source) return {};
  return { snapshot: result.snapshot, problem: result.problem };
}
