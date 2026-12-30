"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { Network } from "./startup";
import { useWalletSession } from "./useWalletSession";

const WalletContext = createContext<ReturnType<typeof useWalletSession> | null>(null);

export function WalletProvider({ network, children }: { network: Network; children: ReactNode }) {
  const session = useWalletSession(network);
  return <WalletContext.Provider value={session}>{children}</WalletContext.Provider>;
}

export function useWallet() {
  const session = useContext(WalletContext);
  if (!session) throw Error("WalletProvider is missing.");
  return session;
}
