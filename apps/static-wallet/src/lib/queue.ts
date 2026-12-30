import { readAfterInclusion } from "./readAfterInclusion";
import {
  decodeFunctionData,
  encodeFunctionData,
  encodePacked,
  erc20Abi,
  keccak256,
  parseAbi,
  parseAbiItem,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";
import { dayStart } from "./transfer";

const added = parseAbiItem(
  "event TransactionAdded(uint256 indexed queueNonce,bytes32 indexed txHash,address to,uint256 value,bytes data,uint8 operation)",
);
const moduleSuccess = parseAbiItem("event ExecutionFromModuleSuccess(address indexed module)");
const transfer = parseAbiItem(
  "event Transfer(address indexed from,address indexed to,uint256 value)",
);
const delayAbi = parseAbi([
  "function txNonce() view returns(uint256)",
  "function queueNonce() view returns(uint256)",
  "function txHash(uint256) view returns(bytes32)",
  "function txCreatedAt(uint256) view returns(uint256)",
  "function txCooldown() view returns(uint256)",
  "function txExpiration() view returns(uint256)",
]);
export type Queued = {
  nonce: bigint;
  hash: Hex;
  calldata: Hex;
  amount: bigint;
  recipient: Address;
  readyAt: bigint;
  expiresAt: bigint;
};
/** Classifies a withdrawal at the given chain timestamp. The expiry timestamp is inclusive. */
export function queueStatus(item: Queued, now: bigint) {
  if (now < item.readyAt) return "waiting";
  return now > item.expiresAt ? "expired" : "ready";
}

// Scan newest first, keeping the snapshot tip fixed. Stop only after the
// requested timestamp is covered, including its block at the page boundary.
/** Yields backward log ranges of at most 10,000 blocks from a fixed snapshot tip. */
async function* historyPages(client: PublicClient, tip: bigint, since: bigint) {
  const size = 10_000n;
  for (let toBlock = tip; ;) {
    const fromBlock = toBlock >= size ? toBlock - size + 1n : 0n;
    yield { fromBlock, toBlock };
    if (fromBlock === 0n) return;
    const first = await client.getBlock({ blockNumber: fromBlock });
    if (first.timestamp <= since) return;
    toBlock = fromBlock - 1n;
  }
}

/**
 * Reconstructs the active Delay queue at a fixed block and checks each log against storage.
 * Returns the head nonce and ordered USDC transfers with their execution windows.
 * Throws when entries are missing or differ from the approved transfer shape or recipients.
 */
export async function readQueue(
  client: PublicClient,
  delay: Address,
  token: Address,
  recipients: Address[],
  blockNumber: bigint,
): Promise<{ head: bigint; queue: Queued[] }> {
  const contract = { address: delay, abi: delayAbi, blockNumber } as const;
  const [head, tail] = await Promise.all([
    client.readContract({ ...contract, functionName: "txNonce" }),
    client.readContract({ ...contract, functionName: "queueNonce" }),
  ]);
  if (head === tail) return { head, queue: [] };
  const [oldest, cooldown, expiration] = await Promise.all([
    client.readContract({ ...contract, functionName: "txCreatedAt", args: [head] }),
    client.readContract({ ...contract, functionName: "txCooldown" }),
    client.readContract({ ...contract, functionName: "txExpiration" }),
  ]);
  if (head > tail || !oldest) throw Error("Cannot verify the withdrawal queue head.");
  /** Reads strictly decoded queue events from Delay for one block range. */
  const page = (range: { fromBlock: bigint; toBlock: bigint }) =>
    client.getLogs({ address: delay, event: added, ...range, strict: true });
  const active: Awaited<ReturnType<typeof page>> = [];
  for await (const range of historyPages(client, blockNumber, oldest)) {
    const logs = await readAfterInclusion(() => page(range));
    active.unshift(
      ...logs.filter((log) => log.args.queueNonce >= head && log.args.queueNonce < tail),
    );
    if (BigInt(active.length) >= tail - head) break;
  }
  if (BigInt(active.length) !== tail - head) throw Error("Cannot verify all pending withdrawals.");
  const queue = await Promise.all(
    active.map(async ({ args }, index) => {
      const nonce = head + BigInt(index);
      const [stored, created] = await Promise.all([
        client.readContract({
          ...contract,
          functionName: "txHash",
          args: [nonce],
        }),
        client.readContract({
          ...contract,
          functionName: "txCreatedAt",
          args: [nonce],
        }),
      ]);
      const hash = keccak256(
        encodePacked(
          ["address", "uint256", "bytes", "uint8"],
          [args.to, args.value, args.data, args.operation],
        ),
      );
      if (
        args.queueNonce !== nonce ||
        args.txHash !== hash ||
        stored !== hash ||
        args.to.toLowerCase() !== token.toLowerCase() ||
        args.value !== 0n ||
        args.operation !== 0 ||
        created === 0n
      )
        throw Error("Queued action does not match the reviewed USDC transfer.");
      const call = decodeFunctionData({ abi: erc20Abi, data: args.data });
      if (
        call.functionName !== "transfer" ||
        !recipients.some((address) => address.toLowerCase() === call.args[0].toLowerCase()) ||
        call.args[1] <= 0n ||
        encodeFunctionData({
          abi: erc20Abi,
          functionName: "transfer",
          args: call.args,
        }) !== args.data
      )
        throw Error("Unrecognized queued token call.");
      return {
        nonce,
        hash,
        calldata: args.data,
        amount: call.args[1],
        recipient: call.args[0],
        readyAt: created + cooldown,
        expiresAt: created + cooldown + expiration,
      };
    }),
  );
  return { head, queue };
}

// For the pinned USDC mock, transfer emits exactly one log before the Safe records
// the successful Delay module call. Match log positions even in multi-operation bundles.
/**
 * Sums today’s successful delayed USDC transfers to approved recipients through the snapshot block.
 */
export async function delayedUsage(
  client: PublicClient,
  safe: Address,
  delay: Address,
  token: Address,
  recipients: Address[],
  blockNumber: bigint,
  now: bigint,
) {
  let total = 0n;
  const start = dayStart(now);
  for await (const range of historyPages(client, blockNumber, start)) {
    const successes = await readAfterInclusion(() =>
      client.getLogs({
        address: safe,
        event: moduleSuccess,
        args: { module: delay },
        ...range,
        strict: true,
      }),
    );
    if (!successes.length) continue;
    const transfers = await readAfterInclusion(() =>
      client.getLogs({
        address: token,
        event: transfer,
        args: { from: safe, to: recipients },
        fromBlock: successes[0].blockNumber,
        toBlock: range.toBlock,
        strict: true,
      }),
    );
    const amounts = new Map(
      transfers.map((l) => [`${l.transactionHash}:${l.logIndex}`, l.args.value]),
    );
    for (const log of successes) {
      const amount = amounts.get(`${log.transactionHash}:${log.logIndex - 1}`);
      if (amount && (await client.getBlock({ blockHash: log.blockHash })).timestamp >= start)
        total += amount;
    }
  }
  return total;
}
