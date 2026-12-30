"use client";

import Link from "next/link";
import type { WalletStatus as WalletSessionStatus } from "../../wallet-session/startup";
import { useWallet } from "../../wallet-session/WalletProvider";
import { ReconnectWallet } from "./ReconnectWallet";
import { WalletStatus } from "./WalletStatus";

export default function WalletPage() {
  const { wallet, record, state, balance, busy, createWallet, reconnect } = useWallet();
  const disabled = !wallet || busy;

  if (!record) {
    return (
      <>
        <h1>Get started</h1>
        <div className="session-actions">
          <button disabled={disabled} onClick={() => void createWallet()}>
            Create wallet
          </button>
          <ReconnectWallet
            chainId={wallet?.manifest.chainId}
            disabled={disabled}
            reconnect={reconnect}
          />
        </div>
      </>
    );
  }

  return (
    <>
      <h1>Your wallet</h1>
      <WalletStatus safe={record.safe} state={state} balance={balance} />
      <WalletAction
        state={state}
        disabled={disabled || !!record.pending}
        onCreate={() => void createWallet()}
      />
    </>
  );
}

function WalletAction({
  state,
  disabled,
  onCreate,
}: {
  state: WalletSessionStatus | undefined;
  disabled: boolean;
  onCreate: () => void;
}) {
  if (state === "ordinary") {
    return (
      <Link className="text" href="/settings">
        Set up protection
      </Link>
    );
  }

  if (state === "undeployed") {
    return (
      <button disabled={disabled} onClick={onCreate}>
        Finish creating wallet
      </button>
    );
  }

  return null;
}
