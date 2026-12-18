"use client";

import React, { useEffect, useState } from "react";
import {
  KEY,
  parseRecord,
  Wallet,
  type WalletRecord,
  type WalletState,
  type Manifest,
} from "../lib/wallet";
import { formatTokenAmount, transferTier, tokenAmount } from "../lib/transfer";
import { queueStatus, type Queued } from "../lib/queue";
import { useSpending } from "../hooks/useSpending";
import { recipientError } from "../lib/model";
export default function WalletApp({ selectedNetwork }: { selectedNetwork: "local" | "sepolia" }) {
  const [balance, setBalance] = useState<string>();
  const [wallet, setWallet] = useState<Wallet>();
  const [record, setRecord] = useState<WalletRecord | null>(null);
  const [state, setState] = useState<WalletState>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(selectedNetwork === "local" ? "Connecting to local research chain…" : "Connecting to Sepolia testnet…");
  const [error, setError] = useState("");
  const [recipient, setRecipient] = useState("");
  const recipientProblem = record && state === "ordinary"
    ? recipientError(recipient, record.safe)
    : "";
  const [amount, setAmount] = useState("1");
  const [confirmation, setConfirmation] = useState("");
  const [settings, setSettings] = useState(false);
  useEffect(() => setSettings(location.hash === "#settings"), []);
  const { snapshot, problem } = useSpending(
    wallet,
    record,
    state === "enabled" && !busy,
  );
  let tier: ReturnType<typeof transferTier> | undefined;
  if (snapshot) {
    try {
      tier = transferTier(tokenAmount(amount), snapshot);
    } catch {
      /* Incomplete amount while typing. */
    }
  }
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const configUrl = selectedNetwork === "local" ? "/local.json" : "/api/sepolia/config";
        const response = await fetch(configUrl, {
          cache: "no-store",
        });
        if (!response.ok) {
          if (selectedNetwork === "local")
            throw Error("Start the disposable local chain to connect this wallet.");
          const detail = await response.json().catch(() => null);
          throw Error(typeof detail?.error === "string" ? detail.error : "Could not load Sepolia settings.");
        }
        const manifest = (await response.json()) as Manifest;
        if (manifest.chainId === 11155111) {
          manifest.rpcUrl = new URL("/api/sepolia/rpc", location.origin).toString();
          manifest.bundlerUrl = manifest.rpcUrl;
        }
        const networkKey = KEY + ":" + (manifest.chainId === 31337 ? manifest.rpcUrl : manifest.chainId);
        const w = new Wallet(
          manifest,
          (r) => {
            localStorage.setItem(networkKey, JSON.stringify(r));
            setRecord({ ...r });
          },
          setMessage,
        );
        await w.preflight();
        if (!active) return;
        if (!navigator.locks)
          throw Error(
            "This browser cannot safely coordinate wallet changes across tabs.",
          );
        await navigator.locks.request(networkKey, async () => {
          const scoped = localStorage.getItem(networkKey);
          const raw = scoped ?? (manifest.chainId === 31337 ? localStorage.getItem(KEY) : null);
          const stored = parseRecord(raw);
          if (raw && !stored) {
            setWallet(undefined);
            throw Error(
              "Saved wallet metadata is invalid. Refusing to create a second wallet.",
            );
          }
          if (scoped === null && stored?.pending)
            throw Error(
              "Resolve the pending operation in the previous wallet before using this local chain.",
            );
          if (scoped === null && raw && stored) {
            await w.validateRecord(stored);
            localStorage.setItem(networkKey, raw);
          }
          setWallet(w);
          setRecord(stored);
          setRecipient(stored?.recipient ?? manifest.recipient ?? "");
          setState(stored ? await w.inspect(stored) : undefined);
          if (stored)
            setBalance(formatTokenAmount(await w.tokenBalance(stored.safe)));
        });
        setMessage("");
      } catch (e) {
        if (active) {
          setError(e instanceof Error ? e.message : String(e));
          setMessage("");
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [selectedNetwork]);
  async function run(
    action: "create" | "enable" | "refresh" | "send" | "cancel" | "execute",
    selected?: Queued,
  ) {
    if (!wallet) return;
    const networkKey = KEY + ":" + (wallet.manifest.chainId === 31337 ? wallet.manifest.rpcUrl : wallet.manifest.chainId);
    setBusy(true);
    setConfirmation("");
    setError("");
    let r = record;
    try {
      if (!navigator.locks)
        throw Error(
          "This browser cannot safely coordinate wallet changes across tabs.",
        );
      await navigator.locks.request(networkKey, async () => {
        const latestRaw = localStorage.getItem(networkKey);
        r = parseRecord(latestRaw);
        if (latestRaw && !r) throw Error("Saved wallet metadata is invalid.");
        setRecord(r);
        if (action === "create") {
          r ??= await wallet.prepare();
          await wallet.create(r);
        } else if (action === "enable" && r) await wallet.enable(r, recipient);
        else if (action === "send" && r) {
          if (!tier) throw Error("Review the amount and current usage first.");
          const result = await wallet.send(r, recipient, amount, tier);
          setConfirmation(
            `${result === "delayed" ? "Queued" : "Sent"} ${amount} USDC to ${recipient}.`,
          );
        } else if (
          (action === "cancel" || action === "execute") &&
          r &&
          selected
        ) {
          await wallet.manageWithdrawal(r, selected, action);
          setConfirmation(
            `Withdrawal #${selected.nonce} ${action === "cancel" ? "cancelled" : "executed"}.`,
          );
        }
        if (r) {
          setState(await wallet.inspect(r));
          setBalance(formatTokenAmount(await wallet.tokenBalance(r.safe)));
        }
        setMessage("");
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setMessage("");
      if (navigator.locks)
        try {
          await navigator.locks.request(networkKey, async () => {
            const latest = parseRecord(localStorage.getItem(networkKey));
            setRecord(latest);
            setState(latest ? await wallet.inspect(latest) : undefined);
          });
        } catch {
          setState(undefined);
        }
    } finally {
      setBusy(false);
    }
  }
  return (
    <main>
      <header>
        <span className="mark">◈</span>
        <strong>One vault</strong>
        <label className="network-picker">
          Network
          <select
            aria-label="Network"
            value={selectedNetwork}
            onChange={(event) => {
              const url = new URL(location.href);
              if (event.target.value === "sepolia") url.searchParams.set("network", "sepolia");
              else url.searchParams.delete("network");
              location.assign(url);
            }}
          >
            <option value="local">Local testnet</option>
            <option value="sepolia">Sepolia testnet</option>
          </select>
        </label>
        <span className="badge">{selectedNetwork === "local" ? "LOCAL TESTNET" : "SEPOLIA TESTNET"}</span>
      </header>
      <section className="card">
        <div className="top">
          <h1>
            {settings
              ? "Settings"
              : record
                ? "Your wallet"
                : "Create your wallet"}
          </h1>
          {record && (
            <button className="text" onClick={() => setSettings(!settings)}>
              {settings ? "← Wallet" : "Settings"}
            </button>
          )}
        </div>
        {!record ? (
          <>
            <p>
              Create a Safe with a passkey. Add spending protection later, at
              the same address.
            </p>
            <button
              disabled={!wallet || busy}
              onClick={() => void run("create")}
            >
              Create wallet
            </button>
          </>
        ) : (
          <>
            <p className="label">
              {state === "ordinary" || state === "enabled"
                ? "SAFE ADDRESS"
                : "PREDICTED SAFE ADDRESS · NOT VERIFIED"}
            </p>
            <p className="address">{record.safe}</p>
            {!settings ? (
              <>
                <div className="balance">
                  {balance ?? "—"} <span>USDC</span>
                </div>
                <p>
                  {state === "enabled"
                    ? "Tiered spending enabled"
                    : state === "ordinary"
                      ? "Wallet ready · tiered spending is off"
                      : state === "undeployed"
                        ? "Creation needs to finish"
                        : state === "blocked"
                          ? "Verification failed · actions locked"
                          : "Checking wallet…"}
                </p>
                {state === "enabled" && snapshot && (
                  <section aria-label="Daily usage">
                    <h2>Daily usage</h2>
                    <dl className="usage">
                      <div>
                        <dt>One-passkey threshold</dt>
                        <dd>
                          {formatTokenAmount(snapshot.onePasskey)} / 10 USDC
                        </dd>
                      </div>
                      <div>
                        <dt>Total instant spending</dt>
                        <dd>
                          {formatTokenAmount(snapshot.combined)} / 30 USDC
                        </dd>
                      </div>
                      <div>
                        <dt>Delayed withdrawals executed</dt>
                        <dd>{formatTokenAmount(snapshot.delayed)} USDC</dd>
                      </div>
                    </dl>
                    <p className="small">
                      Resets at 00:00 UTC. Queued withdrawals do not use the
                      instant allowance.
                    </p>
                  </section>
                )}
                {state === "enabled" && !snapshot && !busy && (
                  <p role="status">
                    {problem || "Reading daily usage and withdrawals…"}
                  </p>
                )}
                {state === "enabled" && (
                  <form
                    onSubmit={(event) => {
                      event.preventDefault();
                      void run("send");
                    }}
                  >
                    <label>
                      Recipient
                      <input required value={recipient} readOnly />
                    </label>
                    <label>
                      Amount (USDC)
                      <input
                        required
                        inputMode="decimal"
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                      />
                    </label>
                    {tier === "base" && <p>Requires one passkey.</p>}
                    {tier === "step-up" && <p>Requires both passkeys.</p>}
                    {tier === "delayed" && (
                      <p>
                        Both passkeys will queue the full amount. You can
                        execute it after 120 seconds.
                      </p>
                    )}
                    <button disabled={busy || !tier}>
                      {tier === "delayed" ? "Queue USDC" : "Send USDC"}
                    </button>
                  </form>
                )}
                {state === "enabled" && snapshot && (
                  <section aria-label="Withdrawal queue">
                    <h2>Withdrawal queue</h2>
                    {!snapshot.queue.length && <p>No pending withdrawals.</p>}
                    {snapshot.queue.map((item, index) => {
                      const status = queueStatus(item, snapshot.now);
                      return (
                        <article key={item.nonce.toString()}>
                          <strong>
                            #{String(item.nonce)} ·{" "}
                            {formatTokenAmount(item.amount)} USDC
                          </strong>
                          <p className="address">{item.recipient}</p>
                          <p>
                            {status === "expired"
                              ? "Expired"
                              : status === "waiting"
                                ? `Ready in ${item.readyAt - snapshot.now}s`
                                : `Ready · expires in ${item.expiresAt - snapshot.now}s`}
                          </p>
                          {index === 0 ? (
                            <div className="queue-actions">
                              <button
                                disabled={busy || status !== "ready"}
                                onClick={() => void run("execute", item)}
                              >
                                Execute withdrawal
                              </button>
                              <button
                                disabled={busy}
                                onClick={() => void run("cancel", item)}
                              >
                                Cancel withdrawal
                              </button>
                            </div>
                          ) : (
                            <p className="small">
                              Available after earlier withdrawals are resolved.
                            </p>
                          )}
                        </article>
                      );
                    })}
                  </section>
                )}
                {state === "ordinary" && (
                  <button onClick={() => setSettings(true)}>Send USDC</button>
                )}
                {state === "undeployed" && (
                  <button disabled={busy} onClick={() => void run("create")}>
                    Finish creating wallet
                  </button>
                )}
              </>
            ) : (
              <>
                <h2>Smart contracts</h2>
                <p>
                  <strong>{selectedNetwork === "local" ? "Local test USDC" : "Sepolia USDC"}</strong> · ERC-20 transfers
                </p>
                <p className="address">{wallet?.manifest.token}</p>
                <p>
                  {state === "enabled"
                    ? "Enabled · verified onchain"
                    : state === "ordinary"
                      ? "Off · your Safe currently has no spending limits"
                      : "Not verified"}
                </p>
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
                  The onchain guard checks total instant spending for each
                  token. Any instant send that takes the daily total above 10
                  USDC requires both passkeys, from any wallet.
                </p>
                <label>
                  Approved USDC recipient
                  <input
                    required
                    placeholder="0x…"
                    aria-describedby="recipient-help recipient-feedback"
                    aria-invalid={!!recipient && !!recipientProblem}
                    value={recipient}
                    readOnly={busy || state !== "ordinary" || !!record.recipient}
                    onChange={(e) => setRecipient(e.target.value.trim())}
                  />
                </label>
                <p className="small" id="recipient-help">
                  {state === "ordinary" && !record.recipient
                    ? "Use a different wallet you control on this network. Setup locks in this address as the only recipient for protected USDC transfers."
                    : "This is the only address approved for protected USDC transfers."}
                </p>
                <div id="recipient-feedback" aria-live="polite">
                  {recipientProblem && <p className="small">{recipientProblem}</p>}
                </div>
                <p className="small">
                  A distinct secondary passkey is required. It is not another
                  Safe owner. Separate credentials may still share a device or
                  sync account. Losing either factor can block future access.
                </p>
                {state === "ordinary" && (
                  <p className="small">
                    Setup is sponsored. Approve each step with your passkey.
                    Keep this Safe empty until protection is verified.
                  </p>
                )}
                {state === "ordinary" && (
                  <button disabled={busy || !!recipientProblem} onClick={() => void run("enable")}>
                    {record.recipient
                      ? "Continue enabling tiered spending"
                      : "Enable protected USDC transfers"}
                  </button>
                )}
                {state === "enabled" && (
                  <div className="verified">
                    ✓ Both guard slots, signers, limits and Delay verified
                  </div>
                )}
              </>
            )}
            <button
              className="text refresh"
              disabled={busy || !wallet}
              onClick={() => void run("refresh")}
            >
              Refresh onchain status
            </button>
          </>
        )}
        {message && <p role="status">{message}</p>}
        {confirmation && <p role="status">{confirmation}</p>}
        {error && <p role="alert">{error}</p>}
        {record?.pending && (
          <p className="small">
            Pending operation:{" "}
            <span className="address">{record.pending.hash}</span>
          </p>
        )}
      </section>
      <footer>{selectedNetwork === "local" ? "Local chain 31337" : "Ethereum Sepolia · chain 11155111"} · Test USDC only.</footer>
    </main>
  );
}
