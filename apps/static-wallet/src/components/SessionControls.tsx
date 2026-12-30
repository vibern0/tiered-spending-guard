import { useState } from "react";
import { KEY, type WalletRecord } from "../lib/model";
import { clearSiteData, readReconnectFile, reconnectFile } from "../lib/session";

export function Logout({ disabled }: { disabled: boolean }) {
  const [backup, setBackup] = useState("");
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  if (!open)
    return (
      <button className="text refresh" disabled={disabled} onClick={() => setOpen(true)}>
        Log out
      </button>
    );

  function download() {
    try {
      const file = reconnectFile();
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([file], { type: "application/json" }));
      link.download = "one-vault-reconnect.json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      setBackup(file);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <section className="session-actions">
      <p>
        Logout clears site data for all wallets and networks in this browser. Keep the reconnect
        file private. You’ll need it and your original passkeys to return.
      </p>
      <button disabled={disabled} onClick={download}>
        Download reconnect file
      </button>
      {backup && (
        <>
          <p>
            Check that the file saved before you continue. Your passkeys and onchain balances stay
            unchanged.
          </p>
          <button
            disabled={disabled}
            onClick={() => {
              void navigator.locks
                .request(KEY, () => clearSiteData(backup))
                .catch((e) => setError(e.message));
            }}
          >
            Clear site data and log out
          </button>
        </>
      )}
      <button
        className="text"
        onClick={() => {
          setOpen(false);
          setBackup("");
          setError("");
        }}
      >
        Cancel
      </button>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

export function Connect({
  chainId,
  disabled,
  connect,
}: {
  chainId?: number;
  disabled: boolean;
  connect: (record: WalletRecord) => void;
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
          <button disabled={disabled} onClick={() => connect(records[index])}>
            Connect with passkey
          </button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
