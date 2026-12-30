import { useState } from "react";
import { reconnectFile } from "../lib/session";

export function LogoutWallet({
  disabled,
  logout,
}: {
  disabled: boolean;
  logout: (backup: string) => Promise<void>;
}) {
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
    <section className="session-actions" aria-label="Log out">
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
          <button disabled={disabled} onClick={() => void logout(backup)}>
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
