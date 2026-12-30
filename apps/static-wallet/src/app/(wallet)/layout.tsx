import { connection } from "next/server";
import type { ReactNode } from "react";
import { WalletShell } from "../../components/WalletShell";
import { isSepoliaWallet } from "../../server/walletNetwork";
import { WalletProvider } from "../../wallet-session/WalletProvider";

export default async function WalletLayout({ children }: { children: ReactNode }) {
  await connection();
  const network = isSepoliaWallet() ? "sepolia" : "local";
  return (
    <WalletProvider key={network} network={network}>
      <WalletShell>{children}</WalletShell>
    </WalletProvider>
  );
}
