"use client";

import Link from "next/link";
import { useWallet } from "../../../wallet-session/WalletProvider";
import type { WalletStatus } from "../../../wallet-session/startup";
import { WalletAddress } from "../../../components/WalletAddress";
import { ProtectionSetup } from "./ProtectionSetup";

const protectionStatus: Partial<Record<WalletStatus, string>> = {
  preview: "Both guard slots match. Refresh onchain status for full verification.",
  enabled: "Enabled · verified onchain",
  ordinary: "Off · your Safe currently has no spending limits",
};

function SpendingLimits() {
  return (
    <>
      <dl>
        <div>
          <dt>One passkey</dt>
          <dd>Up to 10 USDC in total instant spending today</dd>
        </div>
        <div>
          <dt>Both passkeys</dt>
          <dd>Over 10 and up to 30 USDC in total today</dd>
        </div>
        <div>
          <dt>Above the daily limit</dt>
          <dd>Queue with both passkeys · 120-second delay</dd>
        </div>
        <div>
          <dt>Queued transfer expires</dt>
          <dd>600 seconds after the delay</dd>
        </div>
      </dl>
      <p className="small">
        The onchain guard checks total instant spending for each token. Any instant send that takes
        the daily total above 10 USDC requires both passkeys, from any wallet.
      </p>
    </>
  );
}

export default function SettingsPage() {
  const { network, wallet, record, state, busy, enableProtection } = useWallet();
  if (!record || state === "previous") {
    return (
      <>
        <h1>Settings</h1>
        <p>
          {record
            ? "This Safe uses the earlier spending rules. The 24-hour recipient rule requires a new Safe."
            : "Create or connect a wallet to set up protected transfers."}
        </p>
        <Link className="text" href="/">
          Back to wallet
        </Link>
      </>
    );
  }

  const status = state && protectionStatus[state];

  return (
    <>
      <h1>Settings</h1>
      <WalletAddress safe={record.safe} state={state} />
      <h2>Smart contracts</h2>
      <p>
        <strong>{network === "local" ? "Local test USDC" : "Sepolia USDC"}</strong> · ERC-20
        transfers
      </p>
      <p className="address">{wallet?.manifest.token}</p>
      <p>{status ?? "Not verified"}</p>
      <SpendingLimits />
      <ProtectionSetup
        key={`${record.chainId}:${record.safe}`}
        record={record}
        state={state}
        disabled={!wallet || busy || !!record.pending}
        defaultRecipient={wallet?.manifest.recipient}
        enableProtection={enableProtection}
      />
    </>
  );
}
