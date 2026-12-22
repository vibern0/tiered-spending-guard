import assert from "node:assert/strict";
import { test } from "node:test";
import { encodeFunctionData, encodePacked, erc20Abi, keccak256, type PublicClient } from "viem";
import { delayedUsage, readQueue } from "../../../../../apps/static-wallet/src/lib/queue";

import { nextSpendingCheck } from "../../../../../apps/static-wallet/src/lib/transfer";

const safe = "0x0000000000000000000000000000000000000001";
const delay = "0x0000000000000000000000000000000000000002";
const token = "0x0000000000000000000000000000000000000003";
const recipient = "0x0000000000000000000000000000000000000004";
const tip = 12_364_507n;
const midnight = 86400n * 20000n;
const timestamp = (block: bigint) => midnight + 100n + (block - tip) * 12n;
const data = encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [recipient, 31n] });
const txHash = keccak256(encodePacked(["address", "uint256", "bytes", "uint8"], [token, 0n, data, 0]));
const queued = tip - 51_000n;
const values = { txNonce: 2n, queueNonce: 3n, txCreatedAt: timestamp(queued), txHash, txCooldown: 120n, txExpiration: 600n };

function fixture(missing = false) {
  let requests = 0;
  return {
    readContract: async ({ functionName }: { functionName: keyof typeof values }) => values[functionName],
    getBlock: async ({ blockNumber, blockHash }: { blockNumber: bigint; blockHash: string }) =>
      ({ timestamp: timestamp(blockHash ? BigInt(blockHash) : blockNumber) }),
    getLogs: async ({ address, fromBlock, toBlock }: { address: string; fromBlock: bigint; toBlock: bigint }) => {
      assert(++requests < 20);
      assert(fromBlock >= 0n && fromBlock <= toBlock && toBlock <= tip && toBlock - fromBlock < 50_000n);
      if (address === delay) return !missing && fromBlock <= queued && queued <= toBlock
        ? [{ args: { queueNonce: 2n, txHash, to: token, value: 0n, data, operation: 0 } }] : [];
      return [tip - 9n, tip].filter(n => n >= fromBlock && n <= toBlock).map(n => ({
        blockNumber: n, blockHash: String(n), transactionHash: String(n),
        logIndex: address === safe ? 1 : 0, args: { value: 31n },
      }));
    },
  } as unknown as PublicClient;
}

test("daily Delay usage respects provider limits and excludes yesterday", async () => {
  assert.equal(await delayedUsage(fixture(), safe, delay, token, [recipient], tip, timestamp(tip)), 31n);
});

test("an expired withdrawal older than the provider range remains visible for cancellation", async () => {
  const { queue } = await readQueue(fixture(), delay, token, [recipient], tip);
  assert.deepEqual(queue.map(item => item.nonce), [2n]);
  await assert.rejects(readQueue(fixture(true), delay, token, [recipient], tip), /Cannot verify/);
});

test("a lagging log replica retries the same range without omitting the tip", async () => {
  const client = fixture();
  const getLogs = client.getLogs.bind(client);
  const ranges: bigint[] = [];
  const lagging = {
    ...client,
    getLogs: async (args: { toBlock: bigint }) => {
      ranges.push(args.toBlock);
      if (ranges.length === 1) throw Error("block range extends beyond current head block");
      return getLogs(args);
    },
  } as unknown as PublicClient;
  assert.equal(await delayedUsage(lagging, safe, delay, token, [recipient], tip, timestamp(tip)), 31n);
  assert.deepEqual(ranges.slice(0, 2), [tip, tip]);
});

test("Sepolia wakes only for a future policy transition", () => {
  const now = midnight + 100n;
  const item = { readyAt: now + 60n, expiresAt: now + 660n };
  assert.equal(nextSpendingCheck(now, [], []), midnight + 86400n);
  assert.equal(nextSpendingCheck(now, [now + 5n], [item]), now + 5n);
  assert.equal(nextSpendingCheck(now, [now], [item]), item.readyAt);
  assert.equal(nextSpendingCheck(item.readyAt, [], [item]), item.expiresAt + 1n);
});
