import { isAddress, type Address } from "viem";
/**
 * Validates gas and paymaster responses against the allowed fields and local gas caps.
 * Returns gas quantities as bigint and checks any paymaster address against the configured sponsor.
 */
export function providerFields(
  input: unknown,
  kind: "gas" | "stub" | "sponsor",
  paymaster: Address,
  maxCallGas = 12_000_000n,
): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw Error("Malformed provider response.");
  const allowed =
    kind === "gas"
      ? [
          "callGasLimit",
          "verificationGasLimit",
          "preVerificationGas",
          "paymasterVerificationGasLimit",
          "paymasterPostOpGasLimit",
        ]
      : [
          "paymaster",
          "paymasterData",
          "paymasterVerificationGasLimit",
          "paymasterPostOpGasLimit",
          "isFinal",
          "sponsor",
        ];
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (!allowed.includes(key)) throw Error(`Unexpected provider field: ${key}`);
    if (["isFinal", "sponsor"].includes(key)) continue;
    if (key === "paymaster") {
      if (
        typeof value !== "string" ||
        !isAddress(value) ||
        value.toLowerCase() !== paymaster.toLowerCase()
      )
        throw Error("Unexpected sponsor.");
      out[key] = value;
    } else if (key === "paymasterData") {
      if (typeof value !== "string" || !/^0x(?:[\da-f]{2})*$/i.test(value) || value.length > 8194)
        throw Error("Invalid sponsor data.");
      out[key] = value;
    } else {
      if (typeof value !== "string" || !/^0x[\da-f]+$/i.test(value))
        throw Error("Invalid gas estimate.");
      const number = BigInt(value);
      if (number < 0n || number > (key === "callGasLimit" ? maxCallGas : 12_000_000n))
        throw Error("Gas estimate outside local budget.");
      out[key] = number;
    }
  }
  if (
    kind === "gas" &&
    !["callGasLimit", "verificationGasLimit", "preVerificationGas"].every((k) => k in out)
  )
    throw Error("Incomplete gas estimate.");
  if (kind !== "gas") {
    // ERC-7677 requires post-op gas in the v0.7 stub. The final response
    // can omit gas limits already supplied for the same operation.
    const required = ["paymaster", "paymasterData"];
    if (kind === "stub") required.push("paymasterPostOpGasLimit");
    for (const field of required)
      if (!(field in out)) throw Error(`Missing ${field} in ${kind} response.`);
  }
  return out;
}

export class RpcRejection extends Error {
  /** Preserves the JSON-RPC error code alongside the provider message. */
  constructor(
    message: string,
    readonly code: number,
  ) {
    super(message);
  }
}

// Safe4337Module, including calls through the restricted router, catches a
// failed signer call and reports signature failure.
// On Sepolia the placeholder estimated ~299k, while a real assertion needed
// up to 500k in replay. Reserve headroom before the paymaster binds the gas.
/** Applies a 650,000 verification gas floor to deployed Safe operations on Sepolia. */
export function verificationGasForPasskey(
  estimate: bigint,
  chainId: number,
  deployedSafe: boolean,
): bigint {
  return chainId === 11155111 && deployedSafe && estimate < 650_000n ? 650_000n : estimate;
}

// Safe4337InstantRouter validates real passkeys during validation AND execution.
// A placeholder reverts before the bundler can size either phase. Reserve both
// phases before sponsorship, which binds the gas limits into the signed hash.
/**
 * Estimates standard operations through the provided callback. Full-router operations use
 * fixed gas limits for validation and execution on the supported test networks.
 */
export async function operationGas(
  chainId: number,
  fullOperation: boolean,
  estimateStandard: () => Promise<Record<string, unknown>>,
): Promise<Record<string, unknown>> {
  if (!fullOperation) return estimateStandard();
  if (chainId !== 31337 && chainId !== 11155111) throw Error("Unsupported chain.");
  return {
    verificationGasLimit: 2_200_000n,
    callGasLimit: 4_000_000n,
    preVerificationGas: 250_000n,
    paymasterVerificationGasLimit: chainId === 31337 ? 150_000n : 200_000n,
  };
}
