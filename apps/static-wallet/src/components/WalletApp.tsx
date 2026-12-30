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
import { walletStorageKey, listError, recipientError, same } from "../lib/model";
import { Connect, Logout } from "./SessionControls";
import { verifyReconnect } from "../lib/passkey";

function walletError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  if (/status: 429|rate limit|read limit|too many requests/i.test(message))
    return "Provider rate limit reached. Wait a moment before refreshing.";
  return message;
}

export default function WalletApp({ selectedNetwork }: { selectedNetwork: "local" | "sepolia" }) {
  const [balance, setBalance] = useState<string>();
  const [networkKey, setNetworkKey] = useState("");
  const [wallet, setWallet] = useState<Wallet>();
  const [record, setRecord] = useState<WalletRecord | null>(null);
  const [state, setState] = useState<WalletState | "preview">();
  const showSpending = state === "enabled" || state === "preview";
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(
    selectedNetwork === "local"
      ? "Connecting to local research chain…"
      : "Connecting to Sepolia testnet…",
  );
  const [error, setError] = useState("");
  const [recipient, setRecipient] = useState("");
  const [draft, setDraft] = useState([""]);
  const approved = record?.recipients ?? draft;
  const recipientProblem = record && state === "ordinary" ? listError(approved, record.safe) : "";
  const [amount, setAmount] = useState("1");
  const [confirmation, setConfirmation] = useState("");
  const [settings, setSettings] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- Read the browser-only URL after hydration.
  useEffect(() => setSettings(location.hash === "#settings"), []);
  const { snapshot, problem } = useSpending(wallet, record, showSpending && !busy);
  let tier: ReturnType<typeof transferTier> | undefined;
  if (snapshot) {
    try {
      tier = transferTier(tokenAmount(amount), snapshot);
    } catch {
      /* Incomplete amount while typing. */
    }
  }
  const index = approved.findIndex((address) => same(address, recipient));
  const readyAt = snapshot?.readyAt[index];
  const sendProblem =
    record &&
    showSpending &&
    (recipientError(recipient, record.safe) ||
      (tier === "delayed" && index < 0
        ? "Choose an approved withdrawal address from Settings."
        : tier === "delayed" && snapshot && (!readyAt || snapshot.now < readyAt)
          ? "Delayed withdrawals require 24 hours of approval. Available " +
            (readyAt ? new Date(Number(readyAt) * 1000).toLocaleString() : "after verification") +
            "."
          : ""));
  useEffect(() => {
    let active = true;
    const onClear = (event: StorageEvent) => {
      if (event.storageArea === localStorage && event.key === null) {
        sessionStorage.clear();
        location.reload();
      }
    };
    const onRestore = (event: PageTransitionEvent) => {
      if (event.persisted) location.reload();
    };
    window.addEventListener("pageshow", onRestore);
    window.addEventListener("storage", onClear);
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
          throw Error(
            typeof detail?.error === "string" ? detail.error : "Could not load Sepolia settings.",
          );
        }
        const manifest = (await response.json()) as Manifest;
        if (!active) return;
        if (manifest.chainId === 11155111) {
          manifest.rpcUrl = new URL("/api/sepolia/rpc", location.origin).toString();
          manifest.bundlerUrl = manifest.rpcUrl;
        }
        // Preserve the second Sepolia slot for users who already created it.
        const second = walletStorageKey(manifest, true);
        const networkKey =
          localStorage.getItem(second) !== null ? second : walletStorageKey(manifest, false);
        setNetworkKey(networkKey);
        const w = new Wallet(
          manifest,
          (r) => {
            localStorage.setItem(networkKey, JSON.stringify(r));
            setRecord({ ...r });
          },
          setMessage,
        );
        if (!active) return;
        if (!navigator.locks)
          throw Error("This browser cannot safely coordinate wallet changes across tabs.");
        await navigator.locks.request(KEY, async () => {
          if (!active) return;
          const scoped = localStorage.getItem(networkKey);
          const raw = scoped ?? (manifest.chainId === 31337 ? localStorage.getItem(KEY) : null);
          const stored = parseRecord(raw);
          if (raw && !stored) {
            setWallet(undefined);
            throw Error("Saved wallet metadata is invalid. Refusing to create a second wallet.");
          }
          if (scoped === null && stored?.pending)
            throw Error(
              "Resolve the pending operation in the previous wallet before using this local chain.",
            );
          if (scoped === null && raw && stored) {
            await w.validateRecord(stored);
            localStorage.setItem(networkKey, raw);
          }
          if (!stored && manifest.chainId === 31337) await w.preflight();
          setWallet(w);
          setRecord(stored);
          setDraft([manifest.recipient ?? ""]);
          setRecipient(stored?.recipients?.[0] ?? manifest.recipient ?? "");
          if (stored) {
            const [status, balance] = await w.open(stored);
            setState(status);
            setBalance(balance === undefined ? undefined : formatTokenAmount(balance));
          } else setState(undefined);
        });
        setMessage("");
      } catch (e) {
        if (active) {
          setError(walletError(e));
          setMessage("");
        }
      }
    })();
    return () => {
      active = false;
      window.removeEventListener("pageshow", onRestore);
      window.removeEventListener("storage", onClear);
    };
  }, [selectedNetwork]);
  async function run(
    action: "connect" | "create" | "enable" | "refresh" | "send" | "cancel" | "execute",
    selected?: Queued,
    candidate?: WalletRecord,
  ) {
    if (!wallet) return;

    setBusy(true);
    setConfirmation("");
    setError("");
    let r = record;
    try {
      if (!navigator.locks)
        throw Error("This browser cannot safely coordinate wallet changes across tabs.");
      await navigator.locks.request(KEY, async () => {
        const latestRaw = localStorage.getItem(networkKey);
        r = parseRecord(latestRaw);
        if (latestRaw && !r) throw Error("Saved wallet metadata is invalid.");
        if (action === "connect" && candidate) {
          if (latestRaw) throw Error("A wallet is already connected. Refresh this page.");
          const verified = await wallet.inspect(candidate);
          if (verified === "blocked")
            throw Error("The wallet does not match the onchain configuration.");
          await verifyReconnect(candidate.primary);
          wallet.persist(candidate);
          setState(verified);
          setDraft(candidate.recipients ?? [wallet.manifest.recipient ?? ""]);
          setRecipient(candidate.recipients?.[0] ?? wallet.manifest.recipient ?? "");
          setBalance(formatTokenAmount(await wallet.tokenBalance(candidate.safe)));
          setMessage("");
          return;
        }
        if (record?.safe !== r?.safe)
          throw Error("Wallet changed in another tab. Reload this page.");
        setRecord(r);
        if (action === "create") {
          r ??= await wallet.prepare();
          await wallet.create(r);
        } else if (action === "enable" && r) {
          await wallet.enable(r, approved);
          setRecipient(approved[0]);
        } else if (action === "send" && r) {
          if (!tier) throw Error("Review the amount and current usage first.");
          const result = await wallet.send(r, recipient, amount, tier);
          setConfirmation(
            `${result === "delayed" ? "Queued" : "Sent"} ${amount} USDC to ${recipient}.`,
          );
        } else if ((action === "cancel" || action === "execute") && r && selected) {
          await wallet.manageWithdrawal(r, selected, action);
          setConfirmation(
            `Withdrawal #${selected.nonce} ${action === "cancel" ? "cancelled" : "executed"}.`,
          );
        }
        if (action === "send" && wallet.manifest.chainId === 11155111) {
          // The confirmed send triggers a fresh balance and spending snapshot below.
          setState("preview");
          setBalance(undefined);
        } else if (r) {
          const [status, balance] = await wallet.status(r, action === "refresh");
          setState(status);
          setBalance(formatTokenAmount(balance));
        }
        setMessage("");
      });
    } catch (e) {
      setError(walletError(e));
      setMessage("");
      if (action === "refresh" || walletError(e).startsWith("Provider rate limit")) {
        setState(undefined);
        return;
      }
      if (navigator.locks)
        try {
          await navigator.locks.request(KEY, async () => {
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
              url.searchParams.delete("wallet");
              location.assign(url);
            }}
          >
            <option value="local">Local testnet</option>
            <option value="sepolia">Sepolia testnet</option>
          </select>
        </label>
        <span className="badge">
          {selectedNetwork === "local" ? "LOCAL TESTNET" : "SEPOLIA TESTNET"}
        </span>
      </header>
      <section className="card">
        <div className="top">
          <h1>
            {settings && record && state !== "previous"
              ? "Settings"
              : record
                ? "Your wallet"
                : "Get started"}
          </h1>
          {record && state !== "previous" && (
            <button className="text" onClick={() => setSettings(!settings)}>
              {settings ? "← Wallet" : "Settings"}
            </button>
          )}
        </div>
        {!record ? (
          <div className="session-actions">
            <button disabled={!wallet || busy} onClick={() => void run("create")}>
              Create wallet
            </button>
            <Connect
              chainId={wallet?.manifest.chainId}
              disabled={!wallet || busy}
              connect={(candidate) => void run("connect", undefined, candidate)}
            />
          </div>
        ) : (
          <>
            <p className="label">
              {state === "ordinary" || showSpending || state === "previous"
                ? "SAFE ADDRESS"
                : "PREDICTED SAFE ADDRESS · NOT VERIFIED"}
            </p>
            <p className="address">{record.safe}</p>
            {!settings || state === "previous" ? (
              <>
                <div className="balance">
                  {snapshot?.balance !== undefined
                    ? formatTokenAmount(snapshot.balance)
                    : (balance ?? "—")}{" "}
                  <span>USDC</span>
                </div>
                <p>
                  {state === "preview"
                    ? "Saved wallet · full verification before signing"
                    : state === "enabled"
                      ? "Tiered spending enabled"
                      : state === "ordinary"
                        ? "Wallet ready · tiered spending is off"
                        : state === "undeployed"
                          ? "Creation needs to finish"
                          : state === "previous"
                            ? "Previous guard · read-only"
                            : state === "blocked"
                              ? "Verification failed · actions locked"
                              : "Checking wallet…"}
                </p>
                {state === "previous" && (
                  <>
                    <p className="small">
                      This Safe uses the earlier spending rules. The 24-hour recipient rule requires
                      a new Safe. Log out to create another wallet.
                    </p>
                  </>
                )}
                {showSpending && snapshot && (
                  <section aria-label="Daily usage">
                    <h2>Daily usage</h2>
                    <dl className="usage">
                      <div>
                        <dt>One-passkey threshold</dt>
                        <dd>{formatTokenAmount(snapshot.onePasskey)} / 10 USDC</dd>
                      </div>
                      <div>
                        <dt>Total instant spending</dt>
                        <dd>{formatTokenAmount(snapshot.combined)} / 30 USDC</dd>
                      </div>
                      <div>
                        <dt>Delayed withdrawals executed</dt>
                        <dd>{formatTokenAmount(snapshot.delayed)} USDC</dd>
                      </div>
                    </dl>
                    <p className="small">
                      Resets at 00:00 UTC. Queued withdrawals do not use the instant allowance.
                    </p>
                  </section>
                )}
                {showSpending && !snapshot && !busy && (
                  <p role="status">{problem || "Reading daily usage and withdrawals…"}</p>
                )}
                {showSpending && (
                  <form
                    onSubmit={(event) => {
                      event.preventDefault();
                      void run("send");
                    }}
                  >
                    <label>
                      Recipient
                      <input
                        required
                        list="withdrawal-addresses"
                        value={recipient}
                        readOnly={busy}
                        onChange={(e) => setRecipient(e.target.value.trim())}
                      />
                    </label>
                    <datalist id="withdrawal-addresses">
                      {approved.map((address) => (
                        <option key={address} value={address} />
                      ))}
                    </datalist>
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
                        Both passkeys will queue the full amount. You can execute it after 120
                        seconds.
                      </p>
                    )}
                    {sendProblem && <p role="alert">{sendProblem}</p>}
                    <button disabled={busy || !tier || !!sendProblem}>
                      {tier === "delayed" ? "Queue USDC" : "Send USDC"}
                    </button>
                  </form>
                )}
                {showSpending && snapshot && (
                  <section aria-label="Withdrawal queue">
                    <h2>Withdrawal queue</h2>
                    {!snapshot.queue.length && <p>No pending withdrawals.</p>}
                    {snapshot.queue.map((item, index) => {
                      const status = queueStatus(item, snapshot.now);
                      return (
                        <article key={item.nonce.toString()}>
                          <strong>
                            #{String(item.nonce)} · {formatTokenAmount(item.amount)} USDC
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
                              <button disabled={busy} onClick={() => void run("cancel", item)}>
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
                  <strong>
                    {selectedNetwork === "local" ? "Local test USDC" : "Sepolia USDC"}
                  </strong>{" "}
                  · ERC-20 transfers
                </p>
                <p className="address">{wallet?.manifest.token}</p>
                <p>
                  {state === "preview"
                    ? "Both guard slots match. Refresh onchain status for full verification."
                    : state === "enabled"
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
                  The onchain guard checks total instant spending for each token. Any instant send
                  that takes the daily total above 10 USDC requires both passkeys, from any wallet.
                </p>
                {approved.map((address, i) => (
                  <div key={i}>
                    <label>
                      Approved USDC recipient{i ? " " + (i + 1) : ""}
                      <input
                        required
                        placeholder="0x…"
                        aria-describedby="recipient-help recipient-feedback"
                        value={address}
                        readOnly={busy || state !== "ordinary" || !!record.recipients}
                        onChange={(e) =>
                          setDraft(draft.map((item, j) => (i === j ? e.target.value.trim() : item)))
                        }
                      />
                    </label>
                    {i > 0 && state === "ordinary" && !record.recipients && (
                      <button
                        className="text"
                        disabled={busy}
                        onClick={() => setDraft(draft.filter((_, j) => i !== j))}
                      >
                        Remove recipient {i + 1}
                      </button>
                    )}
                  </div>
                ))}
                {state === "ordinary" && !record.recipients && (
                  <button className="text" disabled={busy} onClick={() => setDraft([...draft, ""])}>
                    Add recipient
                  </button>
                )}
                <p className="small" id="recipient-help">
                  Instant sends can go to any valid address except this Safe. Delayed withdrawals
                  require 24 hours of approval on this list. Setup locks the list. Use test
                  addresses you control.
                </p>
                <div id="recipient-feedback" aria-live="polite">
                  {recipientProblem && <p className="small">{recipientProblem}</p>}
                </div>
                <p className="small">
                  A distinct secondary passkey is required. It is not another Safe owner. Separate
                  credentials may still share a device or sync account. Losing either factor can
                  block future access.
                </p>
                {state === "ordinary" && (
                  <p className="small">
                    Setup is sponsored. Approve each step with your passkey. Keep this Safe empty
                    until protection is verified.
                  </p>
                )}
                {state === "ordinary" && (
                  <button disabled={busy || !!recipientProblem} onClick={() => void run("enable")}>
                    {record.recipients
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
        {record && <Logout disabled={busy || !!record.pending} />}
        {message && <p role="status">{message}</p>}
        {confirmation && <p role="status">{confirmation}</p>}
        {error && <p role="alert">{error}</p>}
        {record?.pending && (
          <p className="small">
            Pending operation: <span className="address">{record.pending.hash}</span>
          </p>
        )}
      </section>
      <footer>
        {selectedNetwork === "local" ? "Local chain 31337" : "Ethereum Sepolia · chain 11155111"} ·
        Test USDC only.
      </footer>
    </main>
  );
}
