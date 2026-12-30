# Repository instructions

This repository explores a personal self-custody vault with bounded instant spending and cancellable delayed withdrawals. Treat it as security research and a testnet prototype until an independent review and professional audit say otherwise.

## 2026-12-23 ordinary browser flow retirement

`apps/app` and `apps/backend` were removed. The ordinary-Safe CLI, contracts, SDK research code, historical evidence, and incomplete live/alert/audit gates remain. Do not treat the static wallet's Sepolia execution as completion of those gates. `apps/static-wallet` is the only browser wallet and its allowlisted Next.js routes are its write boundary. Any future ordinary-Safe or native browser flow needs a separately reviewed write boundary before it can submit transactions.

## Required reading

Read these documents in order before changing architecture, contracts, transaction encoding, signers, or dependencies:

1. [Research, threat model, and product direction](packages/core/docs/research/2026-09-16-personal-vault-research.md)
2. [Security-core implementation plan](packages/core/docs/superpowers/plans/2026-09-16-personal-vault-security-core.md)

Before adding or changing passkey, Burner, Cometh, embedded-wallet, or account-abstraction behavior, also read [Signer provider evaluation](packages/core/docs/security/signer-provider-evaluation.md).

The research document defines the intended security properties and scope. The implementation plan defines the approved sequence, file boundaries, tests, and delivery gates. If code and documentation disagree, stop and resolve the discrepancy explicitly; do not silently weaken the documented property.

## 2026-10-19 native Safe ERC-4337 scope amendment

The approved native design permits only the named restricted fallback handler, locked bootstrap factory/helper, and immutable artifact anchors. It permits an initialization-only shared signer followed by a same-key credential-specific owner swap, a contract-only secondary profile with no ECDSA placeholder, and a nonzero fallback only when its exact handler identity, caller suffix, selector, sponsor, and sealed phase are verified. Handler/profile replacement is a separately enumerated delayed maintenance action. This amendment supersedes the older stock-module, nested `execTransaction`, and funder-paid EntryPoint-deposit Phase Two design. It does not authorize implementation until the ordinary-Safe Sepolia receipt, X/Y/Z/cancel/expiry/repair, and independent-alert gate is complete.

The retired ordinary browser flow grants no write authority to the native profile. The native profile must not add an enabled account-abstraction module, generic message validation, a user EOA, an application relay/deployment key, a hidden sponsor proxy, or vault-funded gas.

## Static-wallet Sepolia model-test exception (authorized 2026-11-27; updated 2026-12-16)

The user explicitly authorizes `apps/static-wallet` to exercise its separate EntryPoint 0.7 route on Ethereum Sepolia. For this testnet-only flow, permit the already implemented per-Safe `Safe4337RestrictedRouter` as fallback and enabled module beside Delay, plus `TieredSpendingGuard4337` in both Safe guard slots. This is a scoped exception to the native topology above; it does not amend or complete the native implementation gate.

Use a fresh, empty, disposable Safe created for this experiment. Use only faucet Sepolia ETH and Circle Sepolia USDC. Never reuse the existing ordinary Safe, a funded wallet, or a mainnet credential/account record. The static wallet's Next.js server routes may forward only the configured Sepolia RPC and allowlisted EntryPoint/bundler/paymaster methods; they must not sign, own a user EOA, deploy from an app key, or accept vault-funded gas. Keep provider credentials and journals outside the repository, in server environment configuration. Playwright remains local-only; the user tests Sepolia manually.

This exception permits model testing before the ordinary-Safe live evidence gate is complete; it is not evidence that closes that gate and does not authorize mainnet or production use. Record known limitations as testnet-only. Any known defect that breaks transaction binding, X/Y limits, Delay Z, cancellation, or allows an unlisted spend path blocks a public write until corrected. Other hardening and recovery gaps must be fixed before broader use, and independent review/audit remain required before any production claim.

For this isolated static-wallet flow, the Next.js Node.js server routes in `apps/static-wallet` are the browser's write boundary for strictly allowlisted Sepolia UserOperation RPC forwarding. This replaces the earlier separate loopback gateway process requirement. The wallet may run locally in development or on a server host; provider credentials remain server-only. The routes may not be reused by a future ordinary or native wallet profile.

## Historical code

`RecentTransactionGuard.sol`, `GnosisSafeMock.sol`, and their tests are a 2024 experiment. They are not a production foundation:

- Authorization is disabled.
- Validation is not bound to a specific transaction.
- There is no real queue, cancellation, or spending limit.
- The mock does not reproduce Safe signatures or authorization.
- The code predates Safe 1.5 module guards.

Preserve the prototype under `legacy/` when executing the plan. Do not deploy it, extend it, or cite its tests as security evidence.

## Non-negotiable security rules

- Prefer current audited Safe/Zodiac primitives where they satisfy the requirement. The approved exception is the narrowly scoped `TieredSpendingGuard` required to enforce the single-Safe X/Y/Z policy.
- Verify exact versions, audit status, canonical addresses, and runtime bytecode before use.
- Pin exact dependency versions and commit the lockfile.
- Constrain both Safe owner transactions and module transactions.
- Leave no unrestricted direct-owner or unlisted-module spending path on the Vault Safe.
- Bind authorization to chain, Safe, destination, value, calldata, operation, and nonce.
- Keep the MVP base and step-up instant tiers to native transfers and selected ERC-20 `transfer` calls.
- Deny delegate calls, batches, approvals, Permit/Permit2, arbitrary messages, and unknown calldata on both instant tiers.
- Enforce passkey-only daily spending up to X and combined base-plus-step-up daily spending up to shared Y, per token, with `0 < X < Y`, on one asset-holding Safe.
- Require the Safe-validated signer to be exactly the configured passkey for transfer paths.
- Require a self-authenticating Burner co-signature over the exact Safe transaction for the step-up and delayed tiers.
- Do not add WalletConnect dependencies, adapters, connection flows, or signing paths. If a secondary signer cannot sign through a reviewed non-WalletConnect boundary, stop and write a focused design proposal.
- Enforce per-transaction and per-period limits onchain and per token.
- Require a mandatory delay Z after full approval for delayed-tier operations above Y.
- Delay security-weakening changes; permit immediate tightening only when enforced onchain.
- Treat monitoring as mandatory and non-authorizing.
- Test recovery and cancellation before removing bootstrap control.
- Never use the permissive historical mock as a substitute for actual Safe integration tests.
- Never deploy to mainnet or describe the system as production-ready without independent review and an audit.

## Working practices

- Follow the [code review guidelines](CODE_REVIEW.md).
- Follow the implementation plan task by task and keep its checkboxes current.
- When using `superpowers:writing-plans`, write plan prose in `caveman ultra` style while preserving required Superpowers headers, checkboxes, code blocks, exact commands, paths, signatures, and security wording.
- Use test-driven development for policy, encoding, topology, queue, signer, and monitoring behavior.
- Every new execution path requires a corresponding update to `packages/core/docs/security/call-graph.md` and adversarial tests.
- Every security dependency change requires an update to `packages/core/docs/security/dependency-review.md`.
- Keep static-wallet provider secrets outside the repository and restrict its Next.js routes to the documented Sepolia RPC methods. Future browser flows require their own reviewed write boundary.
- Keep private keys, passkey material, Burner PINs, RPC secrets, and provider credentials out of the repository and logs.
- Generated deployment plans must be unsigned and reproducible before human review.
- Prefer read-only verification scripts that fail closed on missing or inconsistent RPC data.
- Stop and write a focused design proposal if an accepted security property requires custom Solidity beyond `TieredSpendingGuard` and its internal signature/digest helpers.

## Scope boundaries

The first security-core prototype targets one EVM test network, one Safe holding assets, token-denominated X/Y limits, selected native/ERC-20 transfers, a mandatory transaction/module guard, one reviewed Delay module, and a cancellable delayed tier Z.

Arbitrary DeFi, bridges, NFTs, cross-chain synchronization, fiat-oracle limits, broad message signing, unlimited approvals, and production deployment are outside the first plan.
