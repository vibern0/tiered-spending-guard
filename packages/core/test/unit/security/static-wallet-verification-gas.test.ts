import assert from "node:assert/strict";
import { test } from "node:test";
import { verificationGasForPasskey } from "../../../../../apps/static-wallet/src/lib/provider";

test("Sepolia Safe setup reserves enough gas for the real P-256 assertion before sponsorship", () => {
  assert.equal(verificationGasForPasskey(298891n, 11155111, true), 650000n);
  assert.equal(verificationGasForPasskey(800000n, 11155111, true), 800000n);
  assert.equal(verificationGasForPasskey(298891n, 31337, true), 298891n);
  assert.equal(verificationGasForPasskey(298891n, 11155111, false), 298891n);
});
