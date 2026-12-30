"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useWallet } from "../wallet-session/WalletProvider";
import { LogoutWallet } from "./LogoutWallet";

const routes = [
  { href: "/", label: "Wallet" },
  { href: "/send", label: "Send" },
  { href: "/settings", label: "Settings" },
];

export function WalletShell({ children }: { children: ReactNode }) {
  const { network, wallet, record, busy, message, confirmation, error, refresh, logout } =
    useWallet();
  const pathname = usePathname();
  const isLocal = network === "local";
  return (
    <main>
      <header>
        <span className="mark" aria-hidden="true">
          ◈
        </span>
        <strong>One vault</strong>
        <span className="badge">{isLocal ? "LOCAL TESTNET" : "SEPOLIA TESTNET"}</span>
      </header>
      <nav className="wallet-nav" aria-label="Wallet">
        {routes.map(({ href, label }) => (
          <Link key={href} href={href} aria-current={pathname === href ? "page" : undefined}>
            {label}
          </Link>
        ))}
      </nav>
      <section className="card">
        {children}
        {record && (
          <>
            <button
              className="text refresh"
              disabled={busy || !wallet}
              onClick={() => void refresh()}
            >
              Refresh onchain status
            </button>
            <LogoutWallet disabled={busy || !!record.pending} logout={logout} />
          </>
        )}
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
        {isLocal ? "Local chain 31337" : "Ethereum Sepolia · chain 11155111"} · Test USDC only.
      </footer>
    </main>
  );
}
