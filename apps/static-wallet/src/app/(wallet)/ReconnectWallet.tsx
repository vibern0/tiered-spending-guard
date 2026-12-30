import { useState } from "react";
import type { WalletBackup } from "../../lib/walletBackup";

type ReconnectWalletProps = {
  disabled: boolean;
  reconnect: (
    candidate: WalletBackup | undefined,
    selectWallet: (candidates: WalletBackup[]) => void,
  ) => Promise<void>;
};

export function ReconnectWallet({ disabled, reconnect }: ReconnectWalletProps) {
  const [records, setRecords] = useState<WalletBackup[]>([]);
  const [index, setIndex] = useState(0);
  if (!records.length)
    return (
      <button disabled={disabled} onClick={() => void reconnect(undefined, setRecords)}>
        Connect with passkey
      </button>
    );

  return (
    <section>
      <label>
        Wallet
        <select
          value={index}
          disabled={disabled}
          onChange={(event) => setIndex(Number(event.target.value))}
        >
          {records.map(({ record }, position) => (
            <option key={record.safe} value={position}>
              {record.safe}
            </option>
          ))}
        </select>
      </label>
      <button disabled={disabled} onClick={() => void reconnect(records[index], setRecords)}>
        Connect selected wallet
      </button>
      <button
        className="text"
        disabled={disabled}
        onClick={() => {
          setRecords([]);
          setIndex(0);
        }}
      >
        Cancel
      </button>
    </section>
  );
}
