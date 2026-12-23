# Current codebase map

Snapshot: 2026-12-23. The ordinary browser app and backend were retired. Their historical evidence and incomplete live, alert, review, and audit gates remain.

## Workspace layout

```text
apps/
  static-wallet/          Local and Sepolia Safe 4337 model-test wallet
  landing/                Separate public marketing site
packages/core/
  contracts/              Guard, setup helpers, test contracts
  scripts/                Review, verification, rehearsal, monitoring, ordinary CLI
  config/                 Public policies and artifact anchors
  test/                   Unit, real-Safe integration, invariant tests
  docs/                   Research, plans, security decisions, evidence
  legacy/                 Quarantined 2024 experiment
packages/sdk/
  src/                    Reusable encoding, policy, signers, topology, queue, monitoring
  generated/              Ignored public resources published by core compilation
```

## Runtime and trust boundaries

The static wallet serves its browser UI and allowlisted Sepolia RPC forwarding from one Next.js app. Server routes hold provider configuration, never a user signer or relay key. The browser requests WebAuthn approvals; the configured Safe, guard, router, and Delay enforce transaction policy onchain. Local-chain tests use disposable fixtures. See the [static wallet guide](../apps/static-wallet/README.md) and [call graph](../packages/core/docs/security/call-graph.md).

The ordinary-Safe CLI remains in `packages/core/scripts/live/`. It has no browser write boundary. A future ordinary or native browser flow needs separate review and cannot reuse the static wallet's routes. Historical backend architecture is preserved in dated plans and evidence; its gates remain open.

Core builds contracts and publishes exact public resources to SDK `generated/`. Core tools and the static wallet import named SDK subpaths. The static wallet currently uses the guard-signature, call-only batch, and Safe 4337 route encoders; it should use more SDK code only when that code matches its separate EntryPoint 0.7 transaction and signer model. Node-only SDK `pwa`, `live`, resource, and durable monitoring paths must not enter the browser bundle.
