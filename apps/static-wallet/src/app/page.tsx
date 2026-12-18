import WalletApp from "../components/WalletApp";

export const dynamic = "force-dynamic";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ network?: string }>;
}) {
  const params = await searchParams;
  return <WalletApp selectedNetwork={params.network === "sepolia" ? "sepolia" : "local"} />;
}
