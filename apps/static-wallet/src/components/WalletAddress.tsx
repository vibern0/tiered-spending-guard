import type { WalletRecord } from "../lib/model";
import type { WalletStatus } from "../wallet-session/startup";

export function WalletAddress({
  safe,
  state,
}: {
  safe: WalletRecord["safe"];
  state?: WalletStatus;
}) {
  const verified =
    state === "ordinary" || state === "enabled" || state === "preview" || state === "previous";
  return (
    <>
      <p className="label">{verified ? "SAFE ADDRESS" : "PREDICTED SAFE ADDRESS · NOT VERIFIED"}</p>
      <p className="address">{safe}</p>
    </>
  );
}
