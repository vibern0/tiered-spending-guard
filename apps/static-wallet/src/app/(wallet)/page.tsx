"use client";

import Link from "next/link";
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
      {state === "ordinary" && (
        <Link className="text" href="/settings">
          Set up protection
        </Link>
      )}
      {state === "undeployed" && (
        <button disabled={disabled || !!record.pending} onClick={() => void createWallet()}>
          Finish creating wallet
        </button>
      )}
    </>
  );
}
