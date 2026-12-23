import WalletApp from "../components/WalletApp";

export const dynamic = "force-dynamic";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ network?: string }>;
}) {
  const params = await searchParams;
  const sepolia = params.network === "sepolia";
  return <WalletApp selectedNetwork={sepolia ? "sepolia" : "local"} />;
}
