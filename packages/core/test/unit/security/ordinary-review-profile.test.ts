import { expect } from "chai";
import { validatePublicPasskeyBinding } from "../../../scripts/live/ordinary-review-profile";

describe("public ordinary-review passkey bindings", () => {
  const address = "0x6F9c2f4f8526A17f38c9409a8cBF605b34Fa146c" as const;

  it("accepts the public configuration only when the official factory predicts its signer", () => {
    const binding = validatePublicPasskeyBinding({ address, predictedAddress: address, x: 1n, y: 2n, verifiers: 3n });
    expect(binding).to.deep.equal({ address, x: 1n, y: 2n, verifiers: 3n });
  });

  it("rejects empty coordinates or a factory prediction for another signer", () => {
    expect(() => validatePublicPasskeyBinding({ address, predictedAddress: address, x: 0n, y: 2n, verifiers: 3n })).to.throw("onchain passkey configuration is invalid");
    expect(() => validatePublicPasskeyBinding({ address, predictedAddress: "0xF94b0fbDCa0eF0Bf7Bd142aF832Bab17108C0D42", x: 1n, y: 2n, verifiers: 3n })).to.throw("does not resolve to the configured signer");
  });
});
