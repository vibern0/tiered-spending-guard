# Local Sepolia-equivalent testnet for the static wallet

**Status — revised 25 November 2026.** The target application is `apps/static-wallet`. `apps/app` and `apps/backend` are temporary and are intended for removal. This milestone is local testnet only. Playwright runs against a local chain, with Sepolia contract behavior and addresses reproduced as closely as possible. No wallet transaction or Playwright run is required on public Sepolia.

## Scope decision

The selected candidate uses EntryPoint v0.7 and installs `Safe4337InstantRouter` as the restricted fallback **and an enabled module alongside Delay**. It starts from a standard Safe4337Module wallet with empty guard slots. These are substantive exceptions to the October native design, which prohibits an enabled AA module and requires locked bootstrap. The November experiment approved this topology only on chain 31337. This milestone validates the candidate on local infrastructure only. Public-chain deployment is outside scope. [Repository instructions](../../../../../AGENTS.md) · [Router design and limitations](2026-11-19-installable-safe-4337-contract-routing-design.md)

The standalone static wallet is the product target. Keep its local chain, UI and Playwright entry points usable without `apps/app` or `apps/backend`. Public Sepolia RPCs may supply pinned read-only reference data or a local fork. Wallet writes, sponsorship and test transactions remain on the local chain. Any later public-network submission design is separate work and must not become a dependency of this local milestone.

## Network, asset and policy

| | Local testnet | Sepolia reference |
| --- | --- | --- |
| Network | Local chain, local RPC, bundler and sponsor | Ethereum Sepolia, chain ID 11155111 |
| Default asset | Local USDC implementation aligned with the pinned Sepolia token behavior | Circle test USDC at `0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238` |
| Starting state | Fresh local chain and fixture funding | Read-only reference data; no wallet submissions |
| Router rehearsal policy | X = 10 USDC, Y = 30 USDC, one recipient, 120-second cooldown and 600-second execution window | Reference values and runtime only |

One USDC is 1,000,000 units. Reject excess precision before signing. On 24 November the repository’s read-only identity command obtained matching chain, symbol, decimals and proxy runtime from both configured providers at block 12,202,197, hash `0x28f190b43ca09e87976470b6d03744d2843b3e2e5c236f04f1297f57377aa61f`. The proxy runtime hash was `0xcd3f29e2ea9c61dadd48bfeaf8b2884b6de9dfee7bf45329452c4c33d0868ceb`. At that block, both providers also returned implementation `0xDa317C1d3E835dD5F1BE459006471aCAA1289068` from the implementation slot embedded in the proxy runtime. Its bytecode hash was `0xf4898b096a273d86cda13cce6503404da4005565fae6026a94919b231229d85b`. Review and pin the implementation in the unsigned package. Recheck both proxy and implementation before approval and submission. Treat an upgrade, pause, transfer failure or inconsistent read as a reason to stop. [Circle’s address registry](https://developers.circle.com/stablecoins/usdc-contract-addresses) · [Existing Sepolia identity profile](../../../config/sepolia.pwa-phase-one.json)

## Local delivery sequence

1. **Pin the public reference.** Verify Circle test USDC, its proxy implementation and bytecode at a finalized Sepolia block through independent read-only sources. Record the exact chain data in a committed fixture. Public requests in local tests are reads only.
2. **Match local token behavior.** The current fixture models six-decimal metadata, boolean transfer results, balances, standard Transfer events, pause and blacklist behavior. Its bytecode and proxy layout differ from Circle’s implementation. For closer runtime parity, prefer a pinned local Sepolia fork and the actual proxy/implementation. Seed balances only through local fixture state. Fail closed when the pinned reference changes until the fixture and expected hashes are reviewed.
3. **Match execution dependencies.** Pin Safe, passkey signer/verifier, EntryPoint v0.7, restricted router, guard and Zodiac Delay versions and runtime hashes. Prefer exact deployed bytecode on a local Sepolia fork for the token and standard dependencies. Record intentional substitutions such as a local paymaster or fixed gas values. Never describe a substitution as tested public-provider behavior.
4. **Prove local activation and recovery.** Create a fresh local Safe, activate both guards and the router atomically, verify module/fallback identities and signer policy, then exercise signer rotation while both original credentials are available. Loss of either required credential can permanently block repair. Test failed setup, sponsor failure, interrupted submissions, cancellation, expiry, cooldown and X/Y policy boundaries. Keep the Safe empty until activation is verified.
5. **Keep the product standalone.** Keep build, run, local fixture, and Playwright commands under `apps/static-wallet` and root scripts. The static wallet must not import runtime code, configuration or APIs from `apps/app` or `apps/backend`. Their eventual removal is part of the target product direction, subject to moving any required security boundaries and user flows into the static wallet first.

## Acceptance and stopping conditions

- Playwright runs only against local infrastructure. It creates the Safe, enables both guard slots, sends 1 and 9.1 USDC with one and two passkey assertions respectively, queues two identical 20 USDC withdrawals, reloads, cancels only the head and executes the survivor after Z. Check six-decimal balances and sponsor charges. Include precision errors, exact X/Y boundaries, expiry, cancellation, early-execution rejection and delayed repair.
- If pinned reference data, local runtime, policy or receipt disagrees with the fixture, fail the test and require review before changing hashes. Record public Sepolia reads separately from local transaction evidence. No Playwright transaction or wallet deployment runs on public Sepolia in this milestone. Never reuse a GLD wallet or an existing funded Safe for this installation.
