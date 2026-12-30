import {
  concatHex,
  hexToBytes,
  encodeAbiParameters,
  padHex,
  sliceHex,
  size,
  toHex,
  type Address,
  type Hex,
} from "viem";
import { toWebAuthnAccount } from "viem/account-abstraction";
import type { Credential } from "./model";
/** Wraps a WebAuthn proof as a single dynamic Safe contract signature for the signer. */
function contractSlot(owner: Address, payload: Hex): Hex {
  return concatHex([
    padHex(owner, { size: 32 }),
    toHex(65, { size: 32 }),
    "0x00",
    toHex(size(payload), { size: 32 }),
    payload,
  ]);
}
const proofTypes = [
  { type: "bytes" },
  { type: "string" },
  { type: "uint256" },
  { type: "uint256" },
] as const;

/** Builds a dummy Safe signer slot sized for the WebAuthn proof budget used in gas estimation. */
export function estimatePasskeySlot(owner: Address, maxProofBytes: number) {
  // Exercise Safe's contract-signature path with a dummy WebAuthn assertion.
  // Nonzero bytes reserve calldata gas for variable-length client data.
  const scalar = BigInt("0x" + "55".repeat(32));
  // 97 bytes of Safe framing, six ABI words and two padded authenticator words.
  const fieldBytes = Math.floor((maxProofBytes - 97 - 8 * 32) / 32) * 32;
  return contractSlot(
    owner,
    encodeAbiParameters(proofTypes, [
      `0x${"ff".repeat(32)}05ffffffff`,
      '"origin":"https://example.invalid"'.padEnd(fieldBytes, " "),
      scalar,
      scalar,
    ]),
  );
}

/**
 * Prompts the passkey to sign the given hash and returns the encoded Safe signer slot.
 * Rejects unsupported client data, an origin mismatch, or missing user verification.
 */
export async function signPasskey(c: Credential, hash: Hex) {
  const signed = await toWebAuthnAccount({
    credential: c,
    rpId: location.hostname,
  }).sign({ hash });
  const json = signed.webauthn.clientDataJSON;
  const prefix = `{"type":"webauthn.get","challenge":"${btoa(
    String.fromCharCode(
      ...new Uint8Array(
        hash
          .slice(2)
          .match(/../g)!
          .map((x) => parseInt(x, 16)),
      ),
    ),
  )
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "")}",`;
  if (!json.startsWith(prefix) || !json.endsWith("}"))
    throw Error("Unsupported WebAuthn client data layout.");
  const fields = json.slice(prefix.length, -1);
  const parsed = JSON.parse(json);
  if (parsed.origin !== location.origin || parsed.crossOrigin === true)
    throw Error("Passkey origin mismatch.");
  const auth = signed.webauthn.authenticatorData;
  if ((parseInt(auth.slice(66, 68), 16) & 5) !== 5) throw Error("Passkey did not verify the user.");
  return contractSlot(
    c.signer,
    encodeAbiParameters(proofTypes, [
      auth,
      fields,
      BigInt(sliceHex(signed.signature, 0, 32)),
      BigInt(sliceHex(signed.signature, 32, 64)),
    ]),
  );
}

// A local login challenge is deliberately longer than a 32-byte operation digest.
// No assertion is sent to the server or encoded as a Safe signature.
/**
 * Verifies a fresh, domain-separated browser challenge against the saved credential.
 * Checks the credential ID, origin, relying party, user verification, and signature locally.
 */
export async function verifyReconnect(c: Credential) {
  const encoder = new TextEncoder();
  const challenge = new Uint8Array([
    ...encoder.encode("one-vault:reconnect:"),
    ...crypto.getRandomValues(new Uint8Array(32)),
  ]);
  const { signature, webauthn, raw } = await toWebAuthnAccount({
    credential: c,
    rpId: location.hostname,
  }).sign({ hash: toHex(challenge) });
  const client = JSON.parse(webauthn.clientDataJSON);
  const expected = btoa(String.fromCharCode(...challenge))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
  const auth = hexToBytes(webauthn.authenticatorData);
  /** Hashes a UTF-8 string for the WebAuthn relying-party and client-data checks. */
  const digest = async (value: string) =>
    new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
  if (
    raw.id !== c.id ||
    client.type !== "webauthn.get" ||
    client.origin !== location.origin ||
    client.crossOrigin === true ||
    client.challenge !== expected ||
    auth.length < 37 ||
    (auth[32] & 5) !== 5 ||
    toHex(auth.slice(0, 32)) !== toHex(await digest(location.hostname))
  )
    throw Error("The passkey did not verify this connection.");
  const key = await crypto.subtle.importKey(
    "raw",
    new Uint8Array([4, ...hexToBytes(c.publicKey)]),
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["verify"],
  );
  const valid = await crypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    new Uint8Array(hexToBytes(sliceHex(signature, 0, 64))),
    new Uint8Array([...auth, ...(await digest(webauthn.clientDataJSON))]),
  );
  if (!valid) throw Error("The passkey does not match this wallet.");
}
