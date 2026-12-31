# Static wallet Sepolia contract status

**Checked:** 2026-11-27, Ethereum Sepolia (chain ID `11155111`)

At common block `12224276` (`0x234a9c9724de088a2f759d41be904d333178a3e7dcc6221262f2f6e79b7fe790`), PublicNode and Tenderly Gateway agreed on chain ID, block hash, code presence, and runtime hashes for each address below.

| Contract | Sepolia address | Runtime hash | Status |
| --- | --- | --- | --- |
| Safe 1.5 singleton | `0xFf51A5898e281Db6DfC7855790607438dF2ca44b` | `0xdda019cbd7c867a533a2a86e5c53434fdc50b13122b5a5ddb4a8df61b31c20f2` | Deployed |
| Safe proxy factory | `0x14F2982D601c9458F93bd70B218933A6f8165e7b` | `0x967dae4cda22b0c9ef7f31b010bdc1ceb0af9904b0c3dc060b5302e4c18a4529` | Deployed |
| Safe WebAuthn signer factory | `0xF7488fFbe67327ac9f37D5F722d83Fc900852Fbf` | `0xbe9db61b4ee533cb4b1136ef244141db4ca3b7867b44d154db9faeb22f39d7bb` | Deployed |
| Daimo P-256 verifier | `0xc2b78104907F722DABAc4C69f826a522B2754De4` | `0x3cd725b6ba67b40b7979190c41a015e82cf21e098eb61832ba623f8538bab7fc` | Deployed |
| MultiSendCallOnly | `0xA83c336B20401Af773B6219BA5027174338D1836` | `0xcdbdcec38d2f1c7d961b0029ff8416b7e86e9974d6f0e9c9580c7d17fcfb6663` | Deployed |
| EntryPoint 0.7 | `0x0000000071727De22E5E9d8BAf0edAc6f37da032` | `0x8db5ff695839d655407cc8490bb7a5d82337a86a6b39c3f0258aa6c3b582fc58` | Deployed |
| Safe4337Module `0.3.0-1` | `0x75cf11467937ce3F2f357CE24ffc3DBF8fD5c226` | `0x2aea997c4e3cf0e2f333025372e219abcfde81c21fc2f8fb066414a5685dd3e0` | Deployed |
| SafeModuleSetup `0.3.0-1` | `0x2dd68b007B46fBe91B9A7c3EDa5A7a1063cB5b47` | `0xaf2d170bb766d2773c3fa88717f5b3599827478074d3767d1dee55e5c2f3fbcb` | Deployed |
| Safe MultiSend `1.5.0` | `0x218543288004CD07832472D464648173c77D7eB7` | `0xca1147a12963172a93910c5cb2bfa5ad0e941c7f03fc7eb017dd06a8ea4e5604` | Deployed |
| Safe CreateCall `1.5.0` | `0x2Ef5ECfbea521449E4De05EDB1ce63B75eDA90B4` | `0x6b7d8d29bdf7004c4617d95041923774f3f7e74b056bff55c1861c9ec92ce54f` | Deployed |
| Circle Sepolia USDC | `0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238` | `0xcd3f29e2ea9c61dadd48bfeaf8b2884b6de9dfee7bf45329452c4c33d0868ceb` | Deployed |
| Circle Sepolia USDC implementation | `0xDa317C1d3E835dD5F1BE459006471aCAA1289068` | `0xf4898b096a273d86cda13cce6503404da4005565fae6026a94919b231229d85b` | Deployed; matches `implementation()` at the proxy |
| Ordinary baseline Safe | `0xd751a1479f49d63DC61E0081B0b4d8c60623D9a6` | `0x4e381985ca68b3e5d27b4425fa581c19cf33146d3f887a3cfca96f55528ea46f` | Deployed for the separate ordinary-Safe prototype |
| Ordinary baseline guard | `0x91392B9aE9daBa21a1fba3d92fae9fE47a4B48cA` | `0x9321a6a896d85ec04efe82171b12f5f93c4e0c4ea9b34eb376b63ddbbb4ec070` | Deployed; not `TieredSpendingGuard4337` |
| Ordinary baseline Delay | `0xB8E143098CcCb9935228022173c2c987DF5FD53a` | `0xdd928eddfff7b68bd8fff28178c29e3388c1d098051d9262f151c4b534c577b8` | Deployed for the separate ordinary-Safe prototype |

At the November check the app had a selectable Sepolia profile and verifies these pinned shared runtime hashes before signing. For USDC it checks the proxy runtime, reads `implementation()` at signing preflight, confirms the expected implementation address, then checks that implementation's runtime hash. `Safe4337RestrictedRouter`, `TieredSpendingGuard4337` and Zodiac Delay instances originally had Safe-bound constructor data; no static-wallet route contracts or account were deployed during this read-only verification. The server pins the paymaster described below unless both identity settings are supplied. The existing ordinary Safe must not be reused for this installation.

No public wallet operation was submitted during this check. The user has authorized a fresh, disposable static-wallet Sepolia model test before the separate ordinary-Safe evidence gate completes. This does not authorize reuse of the existing ordinary Safe, valuable assets, mainnet, or production. A compatible provider and sponsor must be configured externally. The model-test exception does not close the ordinary-Safe X/Y/Z/cancellation/expiry/repair or independent-alert gate, and remaining recovery, monitoring, code-review and audit gaps preclude production use.

## Pimlico paymaster

On 2026-12-16, Pimlico returned `0x777777777777AeC03fd955926DbF81597e66834C` for an EntryPoint 0.7 Sepolia stub request. At finalized block `0xbc76b6` (`0x704e05ead4112ad3cdbcc42c33c677962fa7d85e09c81af6cd5495b3b88d780a`), the configured RPC, PublicNode and Tenderly agreed on chain ID, block hash and runtime Keccak-256 `0x337b6e1b6c2167c0528c5240c028ead407c673595b2820029b69741b76d98fbc`. The server uses this fixed pair. A stub response does not establish final sponsorship or inclusion.

## December 18 recipient policy release

The original release account `0xaD4D5cd2Ec5beCdB9608baD4c36F0dBe8b2492Bc` deployed only the replacement [TieredSpendingGuard4337](https://sepolia.etherscan.io/address/0x68D005A7dBEF0ed80F1fF3CD23729eBABE0Df157) through Safe CreateCall on chain 11155111. [Transaction receipt](https://sepolia.etherscan.io/tx/0xaa58de31190aee2d7ac3d290fa50e3c8e9c0aea65b4920ace5f84f0b4f57af15) succeeded in block 12364380 (`0xbe55e7ac3c88dff581a6c9704036f3af39c16b73d3e71b20bf95fdc0182484f5`). Gas used was 37,227,866 and the fee was 0.000000763506303794 Sepolia ETH.

The configured RPC, PublicNode and Tenderly agreed on the block hash, receipt success, sender, CreateCall target, zero value and exact unsigned calldata. All 23,488 runtime bytes matched the compiled artifact at that block. Keccak-256 was `0xc5a9ac70cc27bab644714d799421cef39fc9480f62ebd58be5d4bd277bdc92bf`. The running local wallet verified all 16 manifest runtime hashes through its Sepolia RPC route. Existing proxies retain the old guard. New policy testing requires a fresh disposable Safe. No live wallet setup or USDC transfer was performed as part of this deployment.

## December 18 proxy release

Chain 11155111. The configured RPC, PublicNode and Tenderly agreed on block 12363909 (`0x7e4145039c58ac4a2d3fd9dd681c04c1d190d61ccc798862067346ade15d8f13`), successful receipts, exact transaction inputs and all four runtime hashes. The external release account paid 0.000008495281093954 faucet ETH in total. No wallet account was created by this release.

| Shared dependency | Address | Release receipt |
| --- | --- | --- |
| Zodiac ModuleProxyFactory | `0xBe4c0B5C25735d8d8dCD3073Cb0C9D802805E547` | [12363905](https://sepolia.etherscan.io/tx/0x4220b95e975d7b1f784fb94b9030b0a059df29106d05c5a8918d46024186c67c) |
| Safe4337InstantRouter | `0x0eFE6c215c7151fd46AA7535adea2186E732B72d` | [12363907](https://sepolia.etherscan.io/tx/0x97bd6d73c73083683421be909779bae2ac39078e92f5398fcef0b3aa6fb44d00) |
| TieredSpendingGuard4337 | `0x4570bEaC640FB419a5b7eEf4822419f2Dd1E4FAc` | [12363908](https://sepolia.etherscan.io/tx/0xfedcf8a18bd5e50a3c6312c59376975710e1b22f10ac45162e5b8f4192d5d87e) |
| Zodiac Delay fixture | `0x7dc46B89A6E35D2c99A233b79B01Ba82bf32a45c` | [12363909](https://sepolia.etherscan.io/tx/0xbe486db54dc539ebfa2aebf9c76b1bf5e406a6575d62a94a02b0c8a8b5d199f3) |

Generate the current unsigned CreateCall inputs from the root after core compilation with `node packages/core/scripts/static-wallet/sepolia-release.cjs`. Pass `--manifest` to reproduce just the [runtime pins](../../../../apps/static-wallet/src/app/api/sepolia/sepolia-release.json). The shared router hardcodes the standard module, EntryPoint, token and paymaster. Changing one requires a reviewed release. No server deployment endpoint or key exists.

### Read-only Pimlico sizing

The Next.js Sepolia route forwarded a paymaster stub request and gas estimation for a counterfactual Safe, ephemeral software P-256 owner, signed inner Safe transaction and dummy outer signature. The cumulative call-only batches included these steps.

| Simulated contents | Call gas | Verification gas | Pre-verification gas |
| --- | ---: | ---: | ---: |
| Three proxies | 3,699,839 | 3,176,211 | 105,454 |
| Proxies and policy preparation | 6,439,098 | 3,186,098 | 114,108 |
| Proxies, preparation and installation | 6,882,213 | 3,176,211 | 121,156 |

The UI separates these phases with checks between them on a deployed Safe. These estimates establish simulation feasibility only. No final paymaster authorization, live activation receipt or protected transfer was requested. Sepolia acceptance stays manual.

### December 18 Vivaldi activation

Vivaldi 8.3.4191.57 with temporary virtual WebAuthn credentials exercised the real wallet and Sepolia Next.js routes. No Playwright or user credentials were used for this run. The empty disposable Safe `0x9A8F12BEE370c447Dd76a9440437229d54600af8` reproduced AA24 at submission after a verification estimate of 298,891. With the same signed bytes, a direct validation call returned signature failure at 445,000 gas and success at 500,000. These call budgets include RPC call overhead. Safe4337Module catches signer failures and returns failed validation.

The client now raises low Sepolia verification estimates to 650,000 for the deployed Safe standard-module path before final paymaster data and passkey approval. After a successful deployment receipt one RPC read temporarily returned empty Delay code. A later read matched exactly. Setup resumed with no duplicate deployments. The client now retries empty code reads only.

| Operation | Block | Receipt |
| --- | ---: | --- |
| Wallet creation | 12364036 | [Sepolia transaction](https://sepolia.etherscan.io/tx/0xd3073058d3c8e83b350204c09a80e6dfa8f91820ff1370973ec81eb1ae752bc3) |
| Proxy batch | 12364042 | [Sepolia transaction](https://sepolia.etherscan.io/tx/0xdfa6340f7939a87100726a79ddee3881e0a85a5c61d8b7f409bb57f0c5ba656a) |
| Policy preparation | 12364044 | [Sepolia transaction](https://sepolia.etherscan.io/tx/0x9765d6b27f18698f6ca5174dd7e4d405c1f859016054ce202c3cc549ffc14bea) |
| Activation | 12364045 | [Sepolia transaction](https://sepolia.etherscan.io/tx/0x70c27b8c19d59c1b9e8919d1193a8753c50a7f6ef38572d9f2aaed113a4d2fa1) |

All four EntryPoint events showed the expected sender, nonces zero through three, the pinned Pimlico paymaster and success. Vivaldi displayed verified protection and the Safe held zero ETH. This test covers activation only. It does not establish hardware passkey behavior, sponsored spending, recovery, monitoring or the ordinary-Safe evidence gate.

A second disposable Safe, `0x4663AE3BAc78bcdae418A9433A24c19ACF6F804A`, exposed a transient missing block during creation. Reconciliation now retries an unavailable block or empty event result up to five times while retaining the exact block hash and event checks. The local browser regression injects both a missing receipt block and an empty proxy read.

After refreshing and selecting the appropriate virtual authenticator, Vivaldi completed all three activation stages in sequence. The configured paymaster appeared on all four successful EntryPoint events. The Safe held zero ETH and the wallet verified both guard slots, signer configuration, limits and Delay. See [creation](https://sepolia.etherscan.io/tx/0xe3bff5630fd8d322104de5074a74a3aa66af1a9f384f17950e0ac747a8fb865f), [proxies](https://sepolia.etherscan.io/tx/0x884c659d7c7b7b3e4b9c6c6498136d51a85a21e7d8cec0ea5af3434686d903c0), [preparation](https://sepolia.etherscan.io/tx/0x7af0ad2e43edfd5dcb2e66acbf4df681bf4bd9555dcec00af4ed6699783750b5) and [activation](https://sepolia.etherscan.io/tx/0x761b2f4afb8c1c2e7748eb4cf3f284851cee081bb47f27e2ba9fbe6764c0a989). The isolated browser profile was discarded. Never fund these test addresses.

### Protected USDC pre-signing check

A Sepolia 1 USDC base send reproduced AA23 during unsigned estimation. The all-ones placeholder reverted with `UnsupportedSignatureType()` (`0xcc28719c`). A correctly framed dummy assertion reverted with Safe `GS024`. The current router requires valid signatures before a bundler can simulate the operation, and the digest binds both sponsorship and gas.

With the fixed full-operation budget, both paymaster calls succeeded and EntryPoint returned the operation hash for signing. The sponsor matched the pinned address and total reserved gas was 6,650,001. No passkey signature, broadcast or live transfer receipt was obtained. Signed execution with this budget was tested locally only. Live gas sufficiency and protected transfer acceptance remain manual Sepolia checks.
