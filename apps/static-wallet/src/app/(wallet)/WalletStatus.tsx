import { WalletAddress } from "../../components/WalletAddress";
import type { WalletRecord, WalletState } from "../../lib/model";

type State = WalletState | "preview" | undefined;

const status: Record<WalletState | "preview", string> = {
  preview: "Saved wallet · full verification before signing",
  enabled: "Tiered spending enabled",
  ordinary: "Wallet ready · tiered spending is off",
  undeployed: "Creation needs to finish",
  previous: "Previous guard · read-only",
  blocked: "Verification failed · actions locked",
};

export function WalletStatus({
  safe,
  state,
  balance,
}: {
  safe: WalletRecord["safe"];
  state: State;
  balance?: string;
}) {
  return (
    <>
      <WalletAddress safe={safe} state={state} />
      <div className="balance">
        {balance ?? "—"} <span>USDC</span>
      </div>
      <p>{state ? status[state] : "Checking wallet…"}</p>
      {state === "previous" && (
        <p className="small">
          This Safe uses the earlier spending rules. The 24-hour recipient rule requires a new Safe.
          Log out to create another wallet.
        </p>
      )}
    </>
  );
}
