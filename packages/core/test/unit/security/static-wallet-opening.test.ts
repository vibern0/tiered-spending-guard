import assert from "node:assert/strict";
import { test } from "node:test";
import { keccak256, padHex, zeroAddress, type Hex } from "viem";
import { Wallet, type Manifest, type WalletRecord } from "../../../../../apps/static-wallet/src/lib/wallet";

const rpcUrl = "http://localhost:5180/api/sepolia/rpc";
const address = "0x1111111111111111111111111111111111111111";
const manifest: Manifest = {
  chainId: 11155111, rpcUrl, bundlerUrl: rpcUrl, sponsorshipPolicyId: "test",
  hashes: {}, moduleFactory: address, routerImplementation: address,
  delayImplementation: address, guardImplementation: address, tokenImplementation: address,
  entryPoint: address, singleton: address, proxyFactory: address, standardModule: address,
  moduleSetup: address, multiSend: address, multiSendCallOnly: address, signerFactory: address,
  verifier: address, paymaster: address, token: address,
};
const record: WalletRecord = {
  version: 2, chainId: 11155111, safe: zeroAddress, salt: padHex("0x01"),
  initializer: "0x01", primary: { signer: zeroAddress, id: "first", publicKey: "0x01" },
  secondary: { signer: address, id: "second", publicKey: "0x02" }, recipients: [address],
};

test("opening a saved Sepolia wallet checks guard slots and grants no verified status", async () => {
  const wallet = new Wallet(manifest, () => {}, () => {});
  const { guard, delay } = await wallet.components(record);
  wallet.verifyReader = async () => {};
  const reads: string[] = [];
  Object.assign(wallet.client, {
    getChainId: async () => { reads.push("chain"); return 11155111; },
    getProof: async ({ storageKeys }: { storageKeys: Hex[] }) => ({
      address: record.safe,
      storageProof: storageKeys.map(key => { reads.push("slot"); return { key, value: BigInt(guard.address) }; }),
    }),
    getBlock: async () => { reads.push("block"); return { number: 42n, timestamp: 100n }; },
    readContract: async ({ functionName }: { functionName: string }) => {
      reads.push(functionName);
      return functionName === "spendState" ? [0n, 0n, 0n] : 0n;
    },
  });
  assert.deepEqual(await wallet.open(record), ["preview", undefined]);
  const block = await wallet.client.getBlock();
  await wallet.spending(record, guard.address, delay.address, block.number, block.timestamp);
  assert.deepEqual(reads.sort(), ["chain", "slot", "slot", "balanceOf", "block",
    "recipientReadyAt", "spendState", "txNonce", "queueNonce"].sort());

  wallet.inspect = async () => "blocked";
  await assert.rejects(wallet.send(record, address, "1"), /Enable protected/);
  assert.deepEqual(await wallet.status(record), ["blocked", 0n]);
  assert.deepEqual(await wallet.open({ ...record, pending: { hash: padHex("0x01"), label: "pending" } }), ["blocked", 0n]);
  wallet.storageWords = async () => [padHex(guard.address), padHex(zeroAddress)];
  assert.deepEqual(await wallet.open(record), ["blocked", 0n]);
  Object.assign(wallet.client, { getChainId: async () => 1 });
  await assert.rejects(wallet.open(record), /chain/i);
});

test("Sepolia storage reads reject missing, foreign and duplicated proof rows", async () => {
  const wallet = new Wallet(manifest, () => {}, () => {});
  const keys = [padHex("0x01"), padHex("0x02")];
  const rows = keys.map((key, i) => ({ key, value: BigInt(i + 1) }));
  let proof = { address: zeroAddress as string, storageProof: rows };
  Object.assign(wallet.client, { getProof: async () => proof });
  assert.deepEqual(await wallet.storageWords(zeroAddress, keys), keys);
  for (proof of [
    { address: address, storageProof: rows },
    { address: zeroAddress, storageProof: rows.slice(1) },
    { address: zeroAddress, storageProof: [rows[0], rows[0]] },
  ]) await assert.rejects(wallet.storageWords(zeroAddress, keys), /storage/i);
});

test("Sepolia rejects an unpinned read aggregator", async () => {
  const wallet = new Wallet(manifest, () => {}, () => {});
  Object.assign(wallet.client, { getCode: async () => "0x01" });
  await assert.rejects(wallet.verifyReader(), /Multicall3/);
});

test("only pinned code and EntryPoint support survive a warm preflight", async () => {
  const code = "0x6042";
  const hashes = Object.fromEntries(Object.keys(manifest).map(key => [key, keccak256(code)]));
  const m = { ...manifest, hashes };
  const wallet = new Wallet(m, () => {}, () => {});
  wallet.verifyReader = async () => {};
  let reads = 0, discovery = 0, chain = 11155111n;
  let implementation: string = address;
  wallet.rpc = async () => { discovery++; return [address]; };
  Object.assign(wallet.client, {
    getCode: async () => { reads++; return code; },
    readContract: async ({ functionName }: { functionName: string }) =>
      functionName === "getChainId" ? chain : functionName === "implementation" ? implementation : address,
  });
  await wallet.preflight();
  const cold = reads;
  assert.ok(cold > 0);
  await wallet.preflight();
  assert.equal(reads, cold);
  assert.equal(discovery, 1);
  implementation = zeroAddress;
  await assert.rejects(wallet.preflight(), /implementation changed/);
  implementation = address;
  chain = 1n;
  await assert.rejects(wallet.preflight(), /chain changed/);
  wallet.inspect = async () => { await wallet.preflight(); return "blocked"; };
  await assert.rejects(wallet.status(record, true), /chain changed/);
  assert.ok(reads > cold);
  assert.equal(discovery, 2);
});

test("persisted verification rejects changed code and clears on refresh", async () => {
  const saved = new Map<string, string>();
  const previous = (globalThis as any).localStorage;
  (globalThis as any).localStorage = {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => saved.set(key, value),
    removeItem: (key: string) => saved.delete(key),
  };
  try {
    const code = "0x6042";
    const hashes = Object.fromEntries(Object.keys(manifest).map(key => [key, keccak256(code)]));
    const m = { ...manifest, hashes };
    const first = new Wallet(m, () => {}, () => {});
    const c = await first.components(record);
    const codes = (first as any).codes as Map<string, Hex>;
    for (const value of Object.values(m))
      if (typeof value === "string" && value.startsWith("0x") && value.length === 42)
        codes.set(value.toLowerCase(), code);
    for (const proxy of [record.safe, c.router.address, c.delay.address, c.guard.address])
      codes.set(proxy.toLowerCase(), code);
    codes.set("0xca11bde05977b3631167028862be2a173976ca11", code);
    (first as any).saveVerification(record);
    assert.equal(saved.size, 1);
    const second = new Wallet(m, () => {}, () => {});
    await (second as any).restoreVerification(record);
    assert.equal((second as any).verifiedRecord, undefined); // Wrong code cannot satisfy pinned hashes.
    const entry = [...saved][0];
    const tampered = JSON.parse(entry[1]);
    tampered.codes[0][1] = "0x00";
    saved.set(entry[0], JSON.stringify(tampered));
    const third = new Wallet(m, () => {}, () => {});
    await (third as any).restoreVerification(record);
    assert.equal((third as any).verifiedRecord, undefined);
    third.inspect = async () => "blocked";
    third.tokenBalance = async () => 0n;
    await third.status(record, true);
    assert.equal(saved.size, 0);
  } finally { (globalThis as any).localStorage = previous; }
});
