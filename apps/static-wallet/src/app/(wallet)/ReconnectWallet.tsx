import { useState } from "react";
import type { WalletRecord } from "../../lib/model";
import { readReconnectFile } from "../../lib/session";

type ReconnectWalletProps = {
  chainId?: number;
  disabled: boolean;
  reconnect: (record: WalletRecord) => Promise<void>;
};

function ReconnectForm({ chainId, disabled, reconnect }: ReconnectWalletProps) {
  const [records, setRecords] = useState<WalletRecord[]>([]);
  const [index, setIndex] = useState(0);
  const [error, setError] = useState("");
  return (
    <section>
      <p>
        Choose your reconnect file, then verify your primary passkey. The file stays on this device.
      </p>
      <label>
        Reconnect file
        <input
          type="file"
          accept=".json,application/json"
          disabled={disabled}
          onChange={async (event) => {
            const file = event.target.files?.[0];
            setIndex(0);
            setRecords([]);
            setError("");
            if (!file || !chainId) return;
            try {
              setRecords(readReconnectFile(await file.text(), chainId));
            } catch (e) {
              setError(e instanceof SyntaxError ? "Invalid reconnect file." : (e as Error).message);
            }
          }}
        />
      </label>
      {records.length > 1 && (
        <WalletSelect records={records} index={index} disabled={disabled} onChange={setIndex} />
      )}
      {records[index] && (
        <>
          <p className="address">{records[index].safe}</p>
          <button disabled={disabled} onClick={() => void reconnect(records[index])}>
            Connect with passkey
          </button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

function WalletSelect({
  records,
  index,
  disabled,
  onChange,
}: {
  records: WalletRecord[];
  index: number;
  disabled: boolean;
  onChange: (index: number) => void;
}) {
  return (
    <label>
      Wallet
      <select
        value={index}
        disabled={disabled}
        onChange={(event) => onChange(Number(event.target.value))}
      >
        {records.map((record, position) => (
          <option key={position} value={position}>
            {record.safe}
          </option>
        ))}
      </select>
    </label>
  );
}

export function ReconnectWallet(props: ReconnectWalletProps) {
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <button disabled={props.disabled} onClick={() => setOpen(true)}>
        Connect existing wallet
      </button>
    );
  return <ReconnectForm {...props} />;
}
