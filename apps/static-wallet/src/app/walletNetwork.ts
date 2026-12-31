/** The browser test server stays on its disposable chain even when Next loads local dotenv settings. */
export function isLocalWalletTest(env = process.env) {
  return env.STATIC_WALLET_TEST_BUILD === "1" && !!env.STATIC_WALLET_LOCAL_DEPLOYMENT;
}

export function isSepoliaWallet(env = process.env) {
  return !isLocalWalletTest(env) && env.IS_SEPOLIA_TESTNET !== undefined;
}
