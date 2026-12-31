import { isAddress, zeroAddress, type Address, type Hex } from "viem";
import { X, Y } from "./transfer";
export type Manifest = {
  chainId: 31337 | 11155111;
  rpcUrl: string;
  bundlerUrl: string;
  hashes: Record<string, Hex>;
} & Record<
  | "entryPoint"
  | "singleton"
  | "proxyFactory"
  | "standardModule"
  | "moduleSetup"
  | "multiSend"
  | "multiSendCallOnly"
  | "signerFactory"
  | "verifier"
  | "moduleFactory"
  | "routerImplementation"
  | "guardImplementation"
  | "delayImplementation"
  | "paymaster"
  | "token",
  Address
> & {
    recipient?: Address;
    tokenImplementation?: Address;
    sponsorshipPolicyId?: string;
    localDeployment?: string;
  };
export type Credential = { id: string; publicKey: Hex; signer: Address };
export type WalletRecord = {
  version: 2;
  chainId: 31337 | 11155111;
  safe: Address;
  primary: Credential;
  salt: Hex;
  initializer: Hex;
  secondary?: Credential;
  recipients?: Address[];
  pending?: { hash: Hex; label: string };
};
export type WalletState = "undeployed" | "ordinary" | "enabled" | "previous" | "blocked";
export const KEY = "static-vault.local.v2";
export function validDeployment(value: unknown): value is string {
  return typeof value === "string" && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(value);
}

/** Scopes wallet storage by local fixture instance or by chain and Sepolia profile. */
export function walletStorageKey(
  m: Pick<Manifest, "chainId" | "rpcUrl" | "localDeployment">,
  separate: boolean,
) {
  if (m.chainId === 31337) {
    if (!validDeployment(m.localDeployment))
      throw Error("Local wallet fixture identity is missing.");
    return KEY + ":" + m.rpcUrl + ":deployment:" + m.localDeployment;
  }
  return KEY + ":" + m.chainId + (separate ? ":recipient-24h" : "");
}

/** Checks whether both inputs are strings with the same case-insensitive value. */
export const same = (a: unknown, b: unknown) =>
  typeof a === "string" && typeof b === "string" && a.toLowerCase() === b.toLowerCase();

/** Returns a validation message for an invalid, zero, or self recipient, or an empty string. */
export function recipientError(value: string, safe: Address) {
  if (!value) return "Enter the Ethereum address that will receive USDC.";
  if (!/^0x[0-9a-fA-F]{40}$/.test(value)) return "Enter 0x followed by 40 hexadecimal characters.";
  if (!isAddress(value))
    return "Address checksum failed. Copy the address again from the receiving wallet.";
  if (same(value, zeroAddress)) return "The zero address cannot receive protected transfers.";
  if (same(value, safe))
    return "This is your Safe’s own address. Enter a different receiving address.";
  return "";
}

/**
 * Returns the first error for an empty list, invalid recipient, or duplicate address.
 * An empty string means the list passed validation.
 */
export function listError(values: string[], safe: Address) {
  if (!values.length) return "Choose at least one withdrawal recipient.";
  for (const address of values) {
    const error = recipientError(address, safe);
    if (error) return error;
  }
  return new Set(values.map((value) => value.toLowerCase())).size === values.length
    ? ""
    : "Enter each withdrawal address only once.";
}

/**
 * Enforces loopback HTTP for local RPC and the shared wallet-server RPC route for Sepolia.
 * Rejects URL credentials, query strings, and fragments. Sepolia requires a sponsorship ID.
 */
export function assertManifest(
  m: Pick<
    Manifest,
    "chainId" | "rpcUrl" | "bundlerUrl" | "sponsorshipPolicyId" | "localDeployment"
  >,
) {
  if (m.chainId !== 31337 && m.chainId !== 11155111)
    throw Error("Only local testnet and Sepolia are supported.");
  const endpoints = [m.rpcUrl, m.bundlerUrl].map((endpoint) => {
    const u = new URL(endpoint);
    if (u.username || u.password || u.search || u.hash)
      throw Error("Wallet RPC endpoints cannot contain credentials or query parameters.");
    return u;
  });
  if (m.chainId === 31337 && !validDeployment(m.localDeployment))
    throw Error("Local wallet fixture identity is missing. Restart the disposable wallet testnet.");
  if (
    m.chainId === 31337 &&
    endpoints.some(
      (u) => !["localhost", "127.0.0.1", "[::1]"].includes(u.hostname) || u.protocol !== "http:",
    )
  ) {
    throw Error("Local wallet RPC must use a loopback endpoint.");
  }
  if (m.chainId === 11155111) {
    const sameOrigin = endpoints[0].origin === endpoints[1].origin;
    const browserOrigin = typeof window === "undefined" ? undefined : window.location.origin;
    const secureOrigin =
      endpoints[0].protocol === "https:" ||
      (endpoints[0].protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(endpoints[0].hostname));
    if (
      endpoints.some((u) => u.pathname !== "/api/sepolia/rpc") ||
      m.rpcUrl !== m.bundlerUrl ||
      !sameOrigin ||
      (browserOrigin !== undefined && endpoints[0].origin !== browserOrigin) ||
      !secureOrigin ||
      typeof m.sponsorshipPolicyId !== "string" ||
      !m.sponsorshipPolicyId.trim()
    ) {
      throw Error("Sepolia requires this wallet server's RPC route and a sponsorship policy ID.");
    }
  }
}
/** Aliases the manifest check for callers using the original helper name. */
export const assertLocal = assertManifest;
/**
 * Parses a version 2 wallet record and migrates a legacy single recipient to a list.
 * Returns null for missing or invalid data.
 */
export function parseRecord(raw: string | null): WalletRecord | null {
  if (!raw) return null;
  try {
    const r = JSON.parse(raw);
    if (r.recipient !== undefined) {
      if (r.recipients !== undefined) return null;
      r.recipients = [r.recipient];
      delete r.recipient;
    }
    if (
      r.version !== 2 ||
      (r.chainId !== 31337 && r.chainId !== 11155111) ||
      !isAddress(r.safe) ||
      !isAddress(r.primary?.signer) ||
      typeof r.primary?.id !== "string" ||
      !/^0x[0-9a-f]{128}$/i.test(r.primary?.publicKey) ||
      !/^0x[0-9a-f]{64}$/i.test(r.salt) ||
      !/^0x(?:[0-9a-f]{2})+$/i.test(r.initializer) ||
      (r.recipients !== undefined &&
        (!Array.isArray(r.recipients) || listError(r.recipients, r.safe))) ||
      (r.secondary &&
        (!isAddress(r.secondary.signer) ||
          typeof r.secondary.id !== "string" ||
          !/^0x[0-9a-f]{128}$/i.test(r.secondary.publicKey))) ||
      (r.pending &&
        (!/^0x[0-9a-f]{64}$/i.test(r.pending.hash) || typeof r.pending.label !== "string"))
    )
      return null;
    return r;
  } catch {
    return null;
  }
}

/** Classifies deployment and protection flags, checking deployment first. */
export function classifyState(deployed: boolean, ordinary: boolean, enabled: boolean): WalletState {
  if (!deployed) return "undeployed";
  if (enabled) return "enabled";
  return ordinary ? "ordinary" : "blocked";
}
export const ANY_INSTANT = 2;

/**
 * Checks that the guard’s limits, instant recipient mode, and secondary signer match this profile.
 */
export function policyMatches(
  p: readonly unknown[],
  s: readonly unknown[],
  secondary: Address | string,
) {
  return (
    p.length === 5 &&
    p[0] === X &&
    p[1] === Y &&
    p[2] === X &&
    p[3] === Y &&
    Number(p[4]) === ANY_INSTANT &&
    same(s[0], secondary) &&
    Number(s[1]) === 0 &&
    s[2] === true
  );
}
