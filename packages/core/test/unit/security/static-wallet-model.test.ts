import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { walletStorageKey, KEY, assertManifest, parseRecord, type Manifest } from "../../../../../apps/static-wallet/src/lib/model";

const manifest = (chainId: Manifest["chainId"], path: string): Pick<Manifest, "chainId" | "rpcUrl" | "bundlerUrl" | "sponsorshipPolicyId"> => ({
  chainId,
  sponsorshipPolicyId: chainId === 11155111 ? "sp_test" : undefined,
  rpcUrl: `http://127.0.0.1:5181/${path}`,
  bundlerUrl: `http://127.0.0.1:5181/${path}`,
});

describe("static wallet network profiles", () => {
  it("accepts loopback routes for local and Sepolia profiles", () => {
    assert.doesNotThrow(() => assertManifest(manifest(31337, "local-rpc")));
    assert.doesNotThrow(() => assertManifest(manifest(11155111, "api/sepolia/rpc")));
  });

  it("rejects direct credential-bearing or non-loopback Sepolia endpoints", () => {
    assert.throws(() => assertManifest({ ...manifest(11155111, "api/sepolia/rpc"), rpcUrl: "https://rpc.example/key" }));
    assert.throws(() => assertManifest({ ...manifest(11155111, "api/sepolia/rpc"), bundlerUrl: "http://127.0.0.1:5181/local-rpc" }));
    // @ts-expect-error Exercise runtime validation of an unsupported chain.
    assert.throws(() => assertManifest(manifest(1, "mainnet-rpc")));
  });

  it("parses saved wallet records for either supported chain only", () => {
    const common = {
      version: 2,
      safe: "0x0000000000000000000000000000000000000001",
      primary: {
        id: "credential",
        publicKey: `0x${"11".repeat(64)}`,
        signer: "0x0000000000000000000000000000000000000002",
      },
      salt: `0x${"22".repeat(32)}`,
      initializer: "0x1234",
    };
    assert.equal(parseRecord(JSON.stringify({ ...common, chainId: 11155111, version: 1 })), null);
    assert.notEqual(parseRecord(JSON.stringify({ ...common, chainId: 31337 })), null);
    assert.notEqual(parseRecord(JSON.stringify({ ...common, chainId: 11155111 })), null);
    assert.equal(parseRecord(JSON.stringify({ ...common, chainId: 1 })), null);
  });
});


it("isolates new Sepolia setup from the saved wallet without changing local storage keys", () => {
  const sepolia = manifest(11155111, "api/sepolia/rpc");
  const local = manifest(31337, "local-rpc");
  assert.equal(walletStorageKey(sepolia, false), KEY + ":11155111");
  assert.equal(walletStorageKey(sepolia, true), KEY + ":11155111:recipient-24h");
  assert.equal(walletStorageKey(local, true), KEY + ":" + local.rpcUrl);
  assert.equal(walletStorageKey(local, false), walletStorageKey(local, true));
});
