import { connection } from "next/server";
import type { ReactNode } from "react";
import { WalletShell } from "../../components/WalletShell";
import { WalletProvider } from "../../wallet-session/WalletProvider";

export default async function WalletLayout({ children }: { children: ReactNode }) {
  await connection();
  const network = process.env.IS_SEPOLIA_TESTNET === undefined ? "local" : "sepolia";
  return (
    <WalletProvider key={network} network={network}>
      <WalletShell>{children}</WalletShell>
    </WalletProvider>
  );
}
