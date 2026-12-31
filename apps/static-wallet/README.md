# Static wallet

Create a Safe with a passkey on **Wallet**. Open **Settings** to enable tiered spending with a second passkey. **Send** contains the transfer form, daily usage, and withdrawal queue. The local chain uses a six-decimal mock USDC. In Settings, choose one or more withdrawal recipients and enable protected USDC transfers. Send instant USDC to any valid receiving address other than this Safe. A primary passkey can spend 10 USDC per day. Both passkeys can spend up to 30 USDC per day combined. When a send would take instant spending over 30 USDC, the button changes to **Queue USDC**. The address must have been on the list for 24 hours before you can queue the payment with both passkeys. The clock starts when the guard policy is recorded onchain. Setup fixes this list. The recipient receives USDC only when you execute the withdrawal.

For instant USDC sends, queue requests and cancellations, the browser uses fixed gas limits and finalizes sponsorship before signing. The router rejects unsigned gas estimation. The signed operation still undergoes bundler and onchain validation. Every required passkey signs the same operation once. A send of 1 USDC and then 9.1 USDC takes three assertions in total. Queuing 20 USDC after those sends takes two assertions, one from each passkey. Browser tests count credential requests and authenticator events and check their credential IDs.

The wallet applies both thresholds to the same UTC day's total instant spending. Sending 1 USDC shows 1 / 10 USDC and 1 / 30 USDC. Sending another 9.1 USDC requires both passkeys and shows 10 / 10 USDC and 10.1 / 30 USDC. Further instant sends from this wallet require both passkeys until the daily reset. Delayed withdrawals are shown separately.

The updated ERC-4337 guard enforces both thresholds against the same onchain instant total, including submissions from other clients. The primary-only counter records how much was actually sent with one passkey. Older guard deployments keep their original policy. Each fresh local fixture has its own wallet storage scope. Enable protection in Settings on that chain.

Opening a protected Sepolia wallet uses its local record to derive the guard address, check both guard slots, and read the USDC balance once. Incomplete setup, pending submissions and guard mismatches trigger full inspection. Logged-out Sepolia startup makes no blockchain reads.

The first full verification in a tab downloads and checks contract code. The wallet stores pinned code and bundler EntryPoint support in localStorage. Reload validates the cache against the manifest and saved wallet record. Logout and **Refresh onchain status** clear it. Use Refresh to check changes made elsewhere. Repeat sends normally take seven RPC methods through submission and two more if the first receipt check succeeds. On **Send**, the wallet reads the latest block and a combined spending and queue snapshot. Provider throttling, slow inclusion, large recipient lists and withdrawal history can require more reads. Snapshots refresh at UTC midnight, recipient approval, withdrawal readiness or expiry while **Send** is open. Local tests poll the disposable chain so they can advance its clock.

The withdrawal queue survives a page refresh. Cancel the oldest item with one approval from each passkey. Both approve its queue number, token, amount and recipient in one sponsored operation. A changed head requires a fresh review. Choose **Execute withdrawal** after 120 seconds and confirm the sponsored submission with the primary passkey. The execution window lasts 600 seconds. Clear an expired head with **Cancel withdrawal** to reach the next item.

**Sepolia guard deployed and verified.** The [recipient policy release](../../packages/core/docs/evidence/2026-11-27-static-wallet-sepolia-contract-status.md#december-18-recipient-policy-release) applies to fresh installations. Existing guard proxies cannot be upgraded. Use an empty disposable Safe.

The wallet supports both the disposable local chain and Ethereum Sepolia. Sepolia uses Circle test USDC at `0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238`; saved wallets and pending operations are isolated by network. The Sepolia route is an explicitly authorized testnet experiment using a fresh, empty Safe and faucet assets only. Playwright remains local-only. It does not make the route production-ready or close the separate ordinary-Safe evidence gate. See the [Sepolia contract status and pinned runtime hashes](../../packages/core/docs/evidence/2026-11-27-static-wallet-sepolia-contract-status.md) and [rollout design](../../packages/core/docs/superpowers/specs/2026-11-24-static-wallet-sepolia-rollout-design.md).

## Log out and reconnect

Resolve pending operations before choosing **Log out**. Select this wallet’s original primary passkey to save its reconnect metadata. Logout removes the active browser wallet and its verification cache after the server confirms the save. Other wallets and site data remain available. If you cancel, storage is unavailable or the record conflicts with a newer version, the browser keeps the wallet. Leave the existing browser profile intact while resolving the error.

Open **Wallet** on the original hostname and deployment. Choose **Connect with passkey** and select the original primary passkey. Reconnect also requires a committed backup. If several wallets match, select the Safe you want to open. The browser checks the wallet onchain and verifies the primary passkey again before saving the selected wallet locally. A previous guard stays read-only. Keep the second passkey for operations that require it.

The first successful logout saves a supported wallet from existing browser storage. Older local records without a deployment identity need a matching live Safe before the browser assigns them to the current fixture. File-only backups have no in-app migration path. Identify affected users before rollout.

## Local setup

From the repository root, use Node 24 and the workspace lockfile. For the disposable local chain, leave `IS_SEPOLIA_TESTNET` absent from both the server environment and Next.js environment files.

```sh
pnpm install --frozen-lockfile
STATIC_WALLET_RPC_PORT=8555 STATIC_WALLET_UI_PORT=5189 npm run wallet:dev
```

Open **http://localhost:5189** in a browser with passkeys. Keep the command running while using the wallet. Refreshing the page keeps the wallet address and checks its installation onchain. Stopping the command discards the local chain. A fresh browser profile gives a clean onboarding rehearsal.

The wallet uses Next.js so its Sepolia API routes can read provider credentials from the server environment. `npm run wallet:dev` starts the Next.js app and a disposable Hardhat fixture that supplies the local RPC, bundler and paymaster. The fixture funds its own paymaster with test ETH and submits operations to EntryPoint 0.7. It uses fixed local gas estimates. Hosted bundler admission, public sponsorship, repair and independent alerts remain open research gates.

Each fresh fixture credits 1,000 USDC to `0x614f2F5011b9C329770576be59Ae294a6e7D9fdC`. New demo Safes start empty and receive 100 USDC after the fixture sees the same nonzero guard in both slots. The fixture exposes the mock token address and code hash in its local manifest.

To prepare a production Next.js build:

```sh
npm run wallet:build
```

### Enable local reconnect storage

Reconnect storage is off when `WALLET_BACKUP_STORE` is unset. Use Node 24 and a dedicated SQLite file in a directory you own outside the repository. The directory must have mode `0700` and the database mode `0600`. Use a private, persistent directory if you intend to retain records.

Run the migration from the repository root before starting the server. This example uses a disposable directory and the local wallet at port 5189.

```sh
db_dir=$(mktemp -d)
export WALLET_BACKUP_STORE=sqlite
export WALLET_BACKUP_SQLITE_PATH="$db_dir/wallet.sqlite"
export WALLET_BACKUP_ORIGIN=http://localhost:5189
node apps/static-wallet/scripts/migrate-wallet-backup.mjs
STATIC_WALLET_RPC_PORT=8555 STATIC_WALLET_UI_PORT=5189 npm run wallet:dev
```

Set `WALLET_BACKUP_ORIGIN` to the exact browser origin, without a trailing slash. The RP ID is its hostname. The development launcher passes the fixture identity to Next.js. If Next.js runs separately, set `WALLET_BACKUP_DEPLOYMENT_SCOPE` to the `localDeployment` value from the active fixture’s generated `public/local.json`. A fresh fixture gets a new identity even at the same RPC URL. Restoring a metadata database needs the original live fixture and its identity. Stopping the disposable chain discards its onchain state.

For a manual recovery rehearsal, compile the contracts and run the fixture separately with `pnpm --filter @tiered-spending-guard/static-wallet local`. Start Next.js in another terminal with `npm --prefix apps/static-wallet run dev` and set the backup origin to `http://localhost:5180`. Keep the fixture running while pausing and restarting Next.js during recovery.

The migration creates a private database if needed and checks its schema. Missing or incompatible storage fails closed. Keep paths and credentials in the server environment. A store or network outage can prevent logout and reconnect. Keep the wallet in the existing browser and retry once the original deployment and store are available.

### SQLite recovery and retention

Treat the database, sidecars and copies as private. They contain wallet setup and withdrawal addresses, credential identifiers, public verification keys, user handles and authenticator state. Active save attempts also contain a challenge and the proposed metadata. Passkey private keys stay in the authenticator. Keep assertions, challenges, identifiers and wallet data out of logs.

Use SQLite’s online backup facility, such as the SQLite shell’s `.backup` command, to make a consistent copy in an owner-only directory outside the repository. Give new copies mode `0600`. To restore a copy, pause all wallet server instances using that store. Restore into a new private file, check its schema with the migration command, and clear all outstanding attempts in the recovered database before serving requests. [Node SQLite backup documentation](https://nodejs.org/download/docs/v24.13.0/api/sqlite.html)

```sql
DELETE FROM wallet_backup_attempts;
```

Point `WALLET_BACKUP_SQLITE_PATH` at the recovered file and restart the wallet server with the same origin and deployment scope. Keep the original chain running during local recovery. Reconnect with the original primary passkey and verify the Safe. A snapshot can omit subsequent saves or contain older revisions. A conflicting browser record stays local and requires reconciliation before logout.

Attempts expire after five minutes and new options prune expired attempts. Committed wallet and credential metadata remain until an operator deletes them. Set an explicit retention schedule before hosted use. For authorized deletion, pause backup writes and let in-flight requests finish so a save cannot recreate the record during deletion. Clear the outstanding save attempts and the scoped record before resuming writes. Remove credential state only when no remaining wallet depends on it. Apply retention to private copies too. Logout keeps the server backup available for reconnect.

Hosted enablement requires independent review and explicit authorization. Before enabling Sepolia backups, bind the browser wallet slot and server backup requests to the same deployment profile, including when profiles share a browser origin. Test that tabs left open on an earlier profile cannot save or restore under the active profile. Local verification covers Chromium’s passkey APIs. Hosted storage, shared rate limits, physical authenticator coverage and recovery after loss of the original primary passkey remain open.

## Manual Sepolia test

Use a newly created, disposable Safe. If the homepage shows **Previous guard · read-only**, leave that browser profile intact and open a fresh profile to choose **Create wallet**. Never reuse the existing ordinary Safe, a wallet holding real assets, or a mainnet wallet record. Use only faucet Sepolia ETH and Circle Sepolia USDC. The wallet submits Safe/UserOperation actions from your passkey. The Next.js RPC routes forward public reads and allowlisted EntryPoint 0.7 bundler and paymaster methods. Keep reconnect storage disabled for this manual Sepolia test until separately reviewed and authorized.

The wallet requires a Pimlico Sepolia endpoint that supports EntryPoint `0x0000000071727De22E5E9d8BAf0edAc6f37da032`, the `pm_getPaymasterStubData` and `pm_getPaymasterData` methods, and ERC-7677-style sponsorship. Create a sponsorship policy in the Pimlico dashboard and set its ID as `STATIC_WALLET_SEPOLIA_SPONSORSHIP_POLICY_ID`. The server sends that ID in the ERC-7677 context for both paymaster requests and pins it before forwarding. Configure an Ethereum Sepolia read RPC and the Pimlico bundler URL with its API key. Keep provider URLs and API keys in server environment settings or a private environment file outside this repository; never commit them. For a deployed wallet, set these values in the hosting provider's server environment.

The sponsorship policy controls provider-side eligibility and limits. It does not replace the paymaster contract address: the Safe's restricted router pins that onchain address, and the wallet checks the returned paymaster against it before signing.

For local development, store these values in a private environment file outside the repository, then load it and start the wallet. This is the same Next.js server that serves the UI; there is no separate Sepolia gateway process.

```sh
set -a
source "$HOME/.config/tiered-spending-guard/static-wallet-sepolia.env"
set +a
IS_SEPOLIA_TESTNET=1 npm run wallet:dev
```

Set `IS_SEPOLIA_TESTNET` in the Next.js server environment to select Sepolia. Any defined value selects Sepolia, including an empty string. The provider also needs these three settings.

- `STATIC_WALLET_SEPOLIA_RPC_URL` supplies Ethereum Sepolia reads.
- `STATIC_WALLET_SEPOLIA_BUNDLER_URL` supplies Pimlico bundler and paymaster requests.
- `STATIC_WALLET_SEPOLIA_SPONSORSHIP_POLICY_ID` selects the Pimlico policy.

The server defaults to the [verified Sepolia paymaster](../../packages/core/docs/evidence/2026-11-27-static-wallet-sepolia-contract-status.md#pimlico-paymaster). The shared router fixes this identity. A different paymaster requires a new reviewed release. Changing server settings alone will fail preflight. The optional `STATIC_WALLET_SEPOLIA_RECIPIENT` prefills Settings.

Open [Sepolia testnet](http://localhost:5180/) and create a fresh wallet. Enter a test address you control in **Settings → Approved USDC recipient** before enabling protection. Verify the installation before requesting faucet USDC. Start with tiny transfers and check balances, limits, queue timing, cancellation, expiry and receipts in a Sepolia explorer.

The Sepolia API routes fail closed unless the sponsorship policy ID, paymaster address and runtime hash are supplied. They inject the configured policy ID into both allowlisted paymaster requests. If the provider does not support both paymaster methods or does not return the configured paymaster identity, the wallet will refuse the operation. Sepolia writes are manual only; automated Playwright tests remain on local chain 31337.

### Sponsored protection setup

Both networks use the [v2 proxy release](../../packages/core/docs/evidence/2026-11-27-static-wallet-sepolia-contract-status.md#december-18-proxy-release). The local fixture deploys the same artifacts with local addresses. Restart a pre-release disposable chain with `npm run wallet:dev` when you are ready to discard its state. V1 browser records remain untouched in their original namespace. Create a fresh empty v2 wallet. There is no automatic migration.

1. Enter withdrawal recipients in Settings and enroll a distinct secondary passkey.
2. Approve the sponsored proxy batch, policy preparation and installation. Each step requests two primary approvals, one for the Safe transaction and one for the final sponsored operation. No ETH deposit or manual deployment is required.
3. Wait for **Enabled · verified onchain** before requesting test USDC. If setup is interrupted, reopen the same wallet and continue. The wallet verifies deployed code and policy before activating both guards.

The three proxies have fixed implementation targets. The wallet checks their exact addresses, implementation hashes, router configuration and Safe bindings. Vivaldi completed sponsored Sepolia activation with the previous guard on an empty test Safe. Eligibility still depends on the configured Pimlico policy. If an earlier setup failed with AA24, reload the wallet in the same profile and choose **Settings → Continue enabling tiered spending**. Keep the existing credentials and recipient.

## End-to-end wallet test

From the repository root, install the pinned Chromium browser once, then run the wallet test:

```sh
pnpm --filter @tiered-spending-guard/static-wallet exec playwright install chromium
npm run wallet:test
```

Playwright starts a fresh local Hardhat chain, bundler, paymaster and wallet UI for each run. It uses dedicated loopback ports (18547 for RPC and 15180 for the UI), a newly migrated private SQLite store, and isolated Chromium contexts with virtual WebAuthn credentials. The runner shuts down its servers on exit. The test advances the disposable chain clock through the withdrawal cooldown.

The scenario creates a Safe, enables protection in Settings, sends 1 USDC and then 9.1 USDC, to an unlisted address and queues two 20 USDC withdrawals to different approved addresses. It reloads the page, cancels only the first entry, then executes the second after 120 seconds. It checks passkey requests and assertions by credential, both guard slots, the daily meters, token balances, block timestamps and paymaster charges.

The recovery test saves a wallet, takes a consistent SQLite copy, removes the original database, and checks that reconnect fails with the wallet slot empty. It restores the copy, clears outstanding attempts and reconnects to the same Safe with the same virtual primary passkey. This case passes browser requests directly to the real backup handlers so the test can control the database copy. The main scenario also exercises save and reconnect through Next.js over localhost.

The Sepolia server-route boundary can also be exercised against mock providers without sending anything to Sepolia:

```sh
npm --prefix packages/core run test:static-wallet-sepolia-server
```

Wallet teams can use this flow to evaluate opt-in installation on a fresh Safe 1.5. The experimental guard profile is restricted to local and Sepolia test assets. See the [implementation plan](../../packages/core/docs/superpowers/plans/2026-11-20-static-wallet.md).

## Integration for wallet teams

1. Check eligibility onchain. The tested starting configuration is Safe 1.5.0, one credential-specific Safe passkey owner, threshold one, the pinned standard 4337 module as the only module and fallback, and both guard slots empty. Existing token approvals need separate review.
2. Ask the user to review the token, recipient, limits, delay and second credential. Use the existing owner to approve configuration of the per-Safe router, guard and Delay. Verify their code, bindings and policy.
3. Build the atomic installation with `buildSafe4337RouteInstall`. It swaps the fallback and module, enables Delay and sets both guard slots. Run `verifySafe4337RouteTopology` plus asset and signer checks before reporting activation. The same Safe holds the assets.
4. Update Send. For an instant USDC send, encode the pinned guard, token, recipient, amount, tier and expiry in the EntryPoint full-operation call. Sign the versioned router digest with every required credential after finalizing sponsorship. For a delayed proposal or cancellation, have both passkeys approve the corresponding queue or cancellation digest over the final sponsored operation. Submit via a compatible bundler/paymaster. Reconcile the EntryPoint event and read the chain after interruption.

The example has one reviewed ERC-20. Adding more contracts, different signer topologies, delayed policy changes or general contract interaction requires its own integration review. Public sponsorship, recovery, monitoring and audit gates remain open.
