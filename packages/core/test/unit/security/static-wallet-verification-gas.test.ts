import assert from "node:assert/strict";
import { test } from "node:test";
import { operationGas, verificationGasForPasskey } from "../../../../../apps/static-wallet/src/lib/provider";

test("Sepolia deployed Safe operations reserve enough gas for the real P-256 assertion before sponsorship", () => {
  assert.equal(verificationGasForPasskey(298891n, 11155111, true), 650000n);
  assert.equal(verificationGasForPasskey(800000n, 11155111, true), 800000n);
  assert.equal(verificationGasForPasskey(298891n, 31337, true), 298891n);
  assert.equal(verificationGasForPasskey(298891n, 11155111, false), 298891n);
});

test("full-operation USDC requests use bounded gas before signing without a dummy bundler simulation", async () => {
  for (const chainId of [31337, 11155111]) {
    const gas = await operationGas(chainId, true, async () => assert.fail("unsigned router proofs revert AA23"));
    assert.deepEqual(gas, {
      verificationGasLimit: 2_200_000n,
      callGasLimit: 4_000_000n,
      preVerificationGas: 250_000n,
      paymasterVerificationGasLimit: chainId === 31337 ? 150_000n : 200_000n,
    });
  }
});

test("standard operations still estimate and propagate provider failures", async () => {
  const estimate = { verificationGasLimit: 123n, callGasLimit: 456n, preVerificationGas: 789n };
  assert.deepEqual(await operationGas(11155111, false, async () => estimate), estimate);
  await assert.rejects(operationGas(11155111, false, async () => { throw Error("AA23"); }), /AA23/);
});
