# Tiered spending guard

Testnet research for one Safe with bounded instant spending and cancellable delayed withdrawals. No production or mainnet use is authorized without independent review and an audit.

## Current workspace

- [`apps/static-wallet`](apps/static-wallet/README.md): local and Ethereum Sepolia Safe 4337 model-test wallet. Its Next.js server routes forward only allowlisted Sepolia RPC and bundler/paymaster methods; they hold no user signer or relay key.
- [`apps/landing`](apps/landing/README.md): separate landing site. Set `VITE_APP_ORIGIN` to the static wallet origin for its testnet link.
- [`packages/core`](packages/core/README.md): contracts, build, verification, tests, monitoring, and ordinary-Safe CLI research tools.
- [`packages/sdk`](packages/sdk/README.md): reusable TypeScript. The static wallet already imports guard-signature, call-only batch, and Safe 4337 route encoders; core tools use other named subpaths.

The former ordinary browser app and backend were retired. Their historical evidence remains in the repository. The static wallet's Sepolia flow does not complete the ordinary-Safe live, independent-alert, or audit gates. A future ordinary or native browser flow needs a separately reviewed write boundary.

## Local commands

Use Node 24 and the pinned pnpm workspace lockfile.

```sh
pnpm install --frozen-lockfile
pnpm wallet:dev
pnpm build
pnpm sdk:check
pnpm core:verify:sdk
pnpm landing:test
pnpm wallet:test
```

`wallet:test` starts its own disposable chain and Next.js development server in `.next-test`, separate from a running wallet in `.next`.

For manual Sepolia testing, follow the [static wallet guide](apps/static-wallet/README.md#manual-sepolia-test). Use a fresh, empty Safe, faucet Sepolia ETH, and Circle Sepolia USDC. Keep provider credentials outside the repository. The user performs live passkey submissions.

See the [current codebase map](docs/codebase-map.md), [security call graph](packages/core/docs/security/call-graph.md), and [research and threat model](packages/core/docs/research/2026-09-16-personal-vault-research.md) for boundaries and open gates.

## Exploratory

If Hegotá activates [EIP-7851](https://eips.ethereum.org/EIPS/eip-7851) as drafted, a future vault could use a dedicated account with [EIP-7702](https://eips.ethereum.org/EIPS/eip-7702) delegation and permanently disable the original ECDSA key's protocol-level authority. A reviewed wallet implementation could enforce the vault policy directly and make Safe optional. Token permits and other contract-level checks of the old key need separate review because EIP-7851 alone leaves those checks in place.

The existing Safe is already a contract. Migration would move assets to the new account through the Safe's existing withdrawal rules. A cutover plan would need to account for daily spend totals and pending withdrawals. Before moving assets, verify passkey-only spending up to X, co-signed spending up to the shared daily limit Y, and a cancellable delay Z above Y. Wallet upgrades and recovery must preserve those rules or follow the vault's delayed maintenance policy.
