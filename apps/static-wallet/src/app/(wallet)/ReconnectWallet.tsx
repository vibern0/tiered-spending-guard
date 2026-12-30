import { useState } from "react";
import type { WalletRecord } from "../../lib/model";
import { readReconnectFile } from "../../lib/session";

export function ReconnectWallet({
  chainId,
  disabled,
  reconnect,
}: {
  chainId?: number;
  disabled: boolean;
  reconnect: (record: WalletRecord) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [records, setRecords] = useState<WalletRecord[]>([]);
  const [index, setIndex] = useState(0);
  const [error, setError] = useState("");
  if (!open)
    return (
      <button disabled={disabled} onClick={() => setOpen(true)}>
        Connect existing wallet
      </button>
    );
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
        <label>
          Wallet
          <select
            value={index}
            disabled={disabled}
            onChange={(event) => setIndex(Number(event.target.value))}
          >
            {records.map((r, i) => (
              <option key={i} value={i}>
                {r.safe}
              </option>
            ))}
          </select>
        </label>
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
