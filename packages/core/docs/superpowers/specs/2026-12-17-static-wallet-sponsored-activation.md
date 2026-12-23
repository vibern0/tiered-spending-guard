# Sponsored protection activation for the static wallet

**Approved and implemented December 18 for local and Ethereum Sepolia model testing.** See [release and measurements](../../evidence/2026-11-27-static-wallet-sepolia-contract-status.md#december-18-proxy-release). This supersedes direct per-wallet deployment. Records use a fresh v2 namespace. All three proxies deploy in one sponsored batch. A second batch configures the signer and policy. A third atomically activates protection after verification. The router keeps network parameters immutable and stores only the Safe binding per proxy. A fresh Vivaldi test Safe completed sponsored Sepolia activation. Protected transfers and recovery on Sepolia remain unverified.

The user enters a recipient, enrolls the second passkey and approves exact operations. The sponsor pays for every wallet-specific deployment and installation. No file handoff, user ETH, app signing key, or separate backend. A rejected operation leaves an ordinary Safe with setup progress saved. Reconcile pending receipts before retrying. Keep the Safe empty until verified.

## Evidence from December 17

Direct Sepolia gas estimates for Safe CreateCall with the current artifacts were about 37.6M for the guard, 11.6M for the router and 8.2M for Delay. Direct gas estimates exclude the surrounding account operation. [EIP-8037](https://eips.ethereum.org/EIPS/eip-8037) distinguishes state creation costs from regular gas.

For a separate unsigned sizing test, use a counterfactual Safe with dummy signature, standard module, one zero-value CreateCall.performCreate2 call and the configured EntryPoint 0.7. Request pm_getPaymasterStubData followed by eth_estimateUserOperationGas. No final sponsorship or broadcast.

| Deployment | Bundler response |
| --- | --- |
| Guard | Could not deploy contract, including at requested 44M and 70M call gas |
| Router | Exceeds 16M gas excluding EIP-8037 state gas |
| Delay | 9,629,527 call gas |
| 45-byte ERC-1167 runtime pointing at the Safe singleton as a size placeholder | 332,163 call gas |

The placeholder omits initialization. Never install it. These simulations include counterfactual Safe creation and omit the deployed wallet's nested signed Safe transaction. They establish neither an exact provider ceiling nor eligibility for final sponsorship. Increasing client limits alone did not resolve the failure. If a compatible bundler can estimate the complete existing operations and the policy covers them, prefer retaining the existing contracts. Require evidence before switching providers.

## Original design and review criteria

1. Publish one reviewed guard implementation and one reviewed router implementation per network as release infrastructure. Verify deployment feasibility separately, including the large guard. Produce reproducible unsigned deployment plans and pin addresses, versions, factory and runtime hashes. No release key in the wallet or Next.js. Keep the existing per-Safe Delay deployment if the complete operation fits.
2. Use a reviewed deterministic factory for non-upgradeable [ERC-1167](https://eips.ethereum.org/EIPS/eip-1167) instances. Evaluate Zodiac ModuleProxyFactory with exact runtime and audit evidence first. Bind the address to implementation, chain, Safe, version and exact initializer. Deploy and initialize in one reverting transaction. Disable initialization on implementations, reject repeat and reentrant initialization, and forbid upgrades. Reuse an existing instance only after verifying all bindings.
3. Replace constructor-only per-wallet state with write-once initialization. Derive router first, then guard. Preserve Safe version, module hash and EntryPoint checks. Bind router to Safe, standard module, EntryPoint, token and paymaster. Bind guard to Safe, primary signer, Delay, period, exact router address and implementation identity. Preserve initial signer roles and disabled ECDSA. Keep policy, meters, replay state and queue isolated. Two clones can have identical runtime hashes. A hash alone cannot identify the correct Safe.
4. Verify the extra delegatecall preserves the Safe caller, EntryPoint suffix, canonical selectors, signing domain and module guard caller. Keep the initializer unreachable through Safe fallback. Exclude generic calls, arbitrary delegation and new spending paths. Update SDK topology checks and wallet address derivation for both profiles. Version records and reject incompatible partial installations without silently migrating.
5. Sponsor prerequisites separately when needed. Recheck code and configuration before a single atomic installation of policy, secondary signer, Delay, restricted handler and modules, removal of the standard module and both guard slots. Confirm receipts, topology, USDC recipient, X/Y and delay Z before showing enabled. Keep the same server allowlist and policy injection. Reduce deployment budgets to measured requirements.

## Acceptance

- Before implementation update the call graph and dependency review. Test wrong implementation, wrong Safe with identical proxy code, initializer front-running, replay, storage collisions, caller spoofing, cross-wallet signatures, altered policy and interrupted installation. Prove neither guard slot changes on failed installation.
- Run the same factory and contracts locally. Playwright covers empty Safe activation, resume, sponsor charges, both slots, X/Y, queue, cancellation and Z. Add contract coverage for expiry and isolation across two Safes.
- Use the actual nested call and representative passkey sizes to measure each stage. The user performs Sepolia acceptance on a fresh empty disposable Safe. Require successful paymaster-backed EntryPoint receipts, no Safe gas payment and verified installed state. Test protected operations separately before declaring the route usable. No Sepolia Playwright or automatic broadcast.
