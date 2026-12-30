import { readAfterInclusion } from "./readAfterInclusion";
import {
  concatHex,
  createPublicClient,
  defineChain,
  encodeAbiParameters,
  encodeFunctionData,
  erc20Abi,
  isAddress,
  getAddress,
  getContractAddress,
  http,
  hashTypedData,
  toFunctionSelector,
  keccak256,
  padHex,
  parseAbi,
  parseAbiItem,
  size,
  sliceHex,
  toHex,
  zeroAddress,
  type Address,
  type Hex,
  type Abi,
} from "viem";
import {
  createWebAuthnCredential,
  getUserOperationHash,
  toPackedUserOperation,
} from "viem/account-abstraction";
import { sepolia } from "viem/chains";
import artifacts from "./artifacts.json";
import { operationGas, providerFields, RpcRejection, verificationGasForPasskey } from "./provider";
import { X, Y, formatTokenAmount, dailyUsage, transferTier, tokenAmount } from "./transfer";
import { encodeGuardContractSignatures } from "@tiered-spending-guard/sdk/signers/guard-signatures";
import { readQueue, delayedUsage, queueStatus, type Queued } from "./queue";
import { estimatePasskeySlot, signPasskey } from "./passkey";
import {
  assertManifest,
  parseRecord,
  ANY_INSTANT,
  listError,
  recipientError,
  same,
  policyMatches,
  type Manifest,
  type Credential,
  type WalletRecord,
  type WalletState,
} from "./model";
export {
  KEY,
  parseRecord,
  assertManifest,
  classifyState,
  policyMatches,
  type Manifest,
  type WalletRecord,
  type WalletState,
} from "./model";
import {
  buildSafe4337RouteInstall,
  zodiacModuleProxy,
  verifySafe4337RouteTopology,
} from "@tiered-spending-guard/sdk/topology/safe4337-route-install";
import { encodeCallOnlyBatch } from "@tiered-spending-guard/sdk/topology/multisend";

type ArtifactName = keyof typeof artifacts;
/** Returns the ABI for a bundled contract artifact. */
const abi = (name: ArtifactName) => artifacts[name].abi as Abi;

/** Encodes calldata for a function in a bundled contract artifact. */
const data = (name: ArtifactName, functionName: string, args: readonly unknown[] = []) =>
  encodeFunctionData({ abi: abi(name), functionName, args });
// Used only to identify an existing Safe for read-only display.
const previousGuard = {
  address: "0x4570bEaC640FB419a5b7eEf4822419f2Dd1E4FAc",
  hash: "0xefd7b844be9172c0b58b6a4516664f822c19a8ece19558583ae76fe54f765883",
} as const;
const SENTINEL = "0x0000000000000000000000000000000000000001" as Address;
const SLOT = {
  fallback: "0x6c9a6c4a39284e37ed1cf53d337577d14212a4870fb976a4366c693b939918d5",
  guard: "0x4a204f620c8c5ccdca3fd54d003badd85ba500436a431f0cbda4f558c93c34c8",
  moduleGuard: "0xb104e0b93118902c651344349b610029d694cfdec91c589c91ebafbcd0289947",
} as const;
const reader = sepolia.contracts.multicall3;
const readerHash = "0xd5c15df687b16f2ff992fc8d767b4216323184a2bbc6ee2f9c398c318e770891";
const readerAbi = parseAbi([
  "function getChainId() view returns (uint256)",
  "function getCurrentBlockTimestamp() view returns (uint256)",
]);
const epAbi = parseAbi([
  "function getNonce(address,uint192) view returns(uint256)",
  "function getUserOpHash((address sender,uint256 nonce,bytes initCode,bytes callData,bytes32 accountGasLimits,uint256 preVerificationGas,bytes32 gasFees,bytes paymasterAndData,bytes signature)) view returns(bytes32)",
]);
const usdcProxyAbi = parseAbi(["function implementation() view returns (address)"]);
const executeFullOp = toFunctionSelector(
  "executeUserOp((address,uint256,bytes,bytes,bytes32,uint256,bytes32,bytes,bytes),bytes32)",
);
const transferProofTypes = [{ type: "bytes" }, { type: "bytes" }] as const;
const maxProofBytes = 2048;

type TransferApproval = {
  guard: Address;
  requiresSecondary: boolean;
  delayAction?: {
    type: "QueueWithdrawal" | "CancelWithdrawal";
    address: Address;
  };
};
/** Encodes a protected router action with a five-minute deadline and optional cancellation nonce. */
function transferOperation(
  guard: Address,
  token: Address,
  recipient: Address,
  amount: bigint,
  tier: number,
  timestamp: bigint,
  cancelHead?: bigint,
) {
  return concatHex([
    executeFullOp,
    encodeAbiParameters(
      [
        { type: "address" },
        { type: "address" },
        { type: "address" },
        { type: "uint256" },
        { type: "uint8" },
        { type: "uint48" },
      ],
      [guard, token, recipient, amount, tier, Number(timestamp + 300n)],
    ),
    cancelHead === undefined ? "0x" : toHex(cancelHead, { size: 32 }),
  ]);
}

/** Packs zero-value MultiSend calls with operation flags, destinations, and calldata lengths. */
function batch(calls: { to: Address; data: Hex; operation?: 0 | 1 }[]): Hex {
  return concatHex(
    calls.map((c) =>
      concatHex([
        toHex(c.operation ?? 0, { size: 1 }),
        c.to,
        toHex(0, { size: 32 }),
        toHex(size(c.data), { size: 32 }),
        c.data,
      ]),
    ),
  );
}

/** Converts bigint fields to hex quantities in a JSON-compatible copy of the value. */
function rpcJson(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value, (_, v) => (typeof v === "bigint" ? toHex(v) : v)));
}
export class Wallet {
  readonly client;
  private readonly codes = new Map<string, Hex>();
  private supportedEntryPoint?: Address;
  private verifiedRecord?: string;
  private readonly legacyCacheKey: string;
  /** Validates the network manifest and configures the RPC client, cache scope, and UI callbacks. */
  constructor(
    readonly manifest: Manifest,
    readonly persist: (r: WalletRecord) => void,
    readonly progress: (s: string) => void,
  ) {
    assertManifest(manifest);
    this.legacyCacheKey = `static-vault.verified.v1:${keccak256(toHex(JSON.stringify(manifest)))}`;
    this.client = createPublicClient({
      chain: defineChain({
        id: manifest.chainId,
        contracts: manifest.chainId === 11155111 ? { multicall3: reader } : undefined,
        name: manifest.chainId === 31337 ? "Disposable research chain" : "Ethereum Sepolia",
        nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
        rpcUrls: { default: { http: [manifest.rpcUrl] } },
      }),
      batch:
        manifest.chainId === 11155111 ? { multicall: { batchSize: 8192, wait: 5 } } : undefined,
      transport: http(
        manifest.rpcUrl,
        manifest.chainId === 11155111
          ? { batch: { batchSize: 64, wait: 5 }, retryCount: 0, timeout: 35_000 }
          : {},
      ),
    });
  }

  /** Fingerprints stable wallet metadata independently of the pending operation journal. */
  private recordKey(r: WalletRecord) {
    const { pending, ...stable } = r;
    return keccak256(toHex(JSON.stringify(stable)));
  }

  private walletCacheKey(r: WalletRecord) {
    return this.legacyCacheKey + ":" + r.safe.toLowerCase();
  }

  /** Removes this wallet's cache. Legacy cache entries may belong to another wallet. */
  clearVerification(r: WalletRecord) {
    this.codes.clear();
    this.supportedEntryPoint = undefined;
    this.verifiedRecord = undefined;
    if (typeof localStorage === "undefined") return;
    localStorage.removeItem(this.walletCacheKey(r));
    const legacy = localStorage.getItem(this.legacyCacheKey);
    if (legacy === null) return;
    try {
      const saved = JSON.parse(legacy);
      if (saved?.record === this.recordKey(r)) localStorage.removeItem(this.legacyCacheKey);
    } catch {
      // An unreadable legacy entry cannot be assigned to this wallet.
    }
  }

  /** Restores Sepolia bytecode only when the saved record and every expected runtime hash match. */
  private restoreVerification(r: WalletRecord) {
    if (
      this.manifest.chainId !== 11155111 ||
      this.verifiedRecord ||
      typeof localStorage === "undefined"
    )
      return;
    try {
      const saved = JSON.parse(
        localStorage.getItem(this.walletCacheKey(r)) ??
          localStorage.getItem(this.legacyCacheKey) ??
          "null",
      );
      if (
        saved?.record !== this.recordKey(r) ||
        !Array.isArray(saved.codes) ||
        saved.codes.length > 24
      )
        return;
      const c = this.components(r);
      return c.then(({ router, delay, guard, hashes }) => {
        const expected = new Map<string, Hex>([
          ...Object.entries(this.manifest.hashes)
            .filter(([name]) => name in this.manifest)
            .map(
              ([name, hash]) =>
                [String(this.manifest[name as keyof Manifest]).toLowerCase(), hash as Hex] as const,
            ),
          [reader.address.toLowerCase(), readerHash],
          [r.safe.toLowerCase(), hashes.safe],
          [router.address.toLowerCase(), hashes.router],
          [delay.address.toLowerCase(), hashes.delay],
          [guard.address.toLowerCase(), hashes.guard],
        ]);
        if (this.manifest.tokenImplementation && this.manifest.hashes.tokenImplementation)
          expected.set(
            this.manifest.tokenImplementation.toLowerCase(),
            this.manifest.hashes.tokenImplementation,
          );
        const codes = new Map<string, Hex>();
        for (const [address, code] of saved.codes) {
          if (
            typeof address !== "string" ||
            typeof code !== "string" ||
            !expected.has(address) ||
            !same(keccak256(code as Hex), expected.get(address))
          )
            return;
          codes.set(address, code as Hex);
        }
        if ([...expected.keys()].some((address) => !codes.has(address))) return;
        this.codes.clear();
        for (const [address, code] of codes) this.codes.set(address, code as Hex);
        this.supportedEntryPoint = this.manifest.entryPoint;
        this.verifiedRecord = saved.record;
      });
    } catch {
      /* Missing or invalid cache triggers full verification. */
    }
  }

  /**
   * Caches verified runtime bytes and the record fingerprint in memory and local storage when
   * available.
   */
  private saveVerification(r: WalletRecord) {
    if (this.manifest.chainId !== 11155111 || typeof localStorage === "undefined") return;
    this.verifiedRecord = this.recordKey(r);
    try {
      localStorage.setItem(
        this.walletCacheKey(r),
        JSON.stringify({
          record: this.verifiedRecord,
          codes: [...this.codes],
        }),
      );
    } catch {
      /* In-memory verification remains usable. */
    }
  }

  /** Sends JSON-RPC to the configured bundler endpoint and preserves provider rejection codes. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- The response shape depends on the RPC method.
  async rpc(method: string, params: unknown[] = []): Promise<any> {
    const response = await fetch(this.manifest.bundlerUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method,
        params: rpcJson(params),
      }),
    });
    if (response.status === 429)
      throw Error("Provider rate limit reached. Wait before refreshing.");
    if (!response.ok) throw Error("Bundler unavailable.");
    const result = await response.json();
    if (result.error) throw new RpcRejection(result.error.message, result.error.code);
    return result.result;
  }

  /** Reads a view function using the named bundled artifact ABI. */
  async read(
    name: ArtifactName,
    address: Address,
    functionName: string,
    args: readonly unknown[] = [],
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- The return type depends on the runtime ABI.
  ): Promise<any> {
    return this.client.readContract({
      abi: abi(name),
      address,
      functionName,
      args,
    });
  }

  // Only runtime bytes checked against independent pins enter this wallet's cache.
  /** Checks contract bytecode against its expected hash before adding it to the Sepolia cache. */
  private async runtime(address: Address, expected: Hex, label: string) {
    const key = address.toLowerCase();
    const code = this.codes.get(key) ?? (await this.client.getCode({ address }));
    const network = this.manifest.chainId === 31337 ? "Local" : "Sepolia";
    if (label === "guardImplementation" && (!code || code === "0x"))
      throw Error(
        `${network} RPC returned no guard code at ${address}. Wallet access is blocked. Verify the guard deployment and reload.`,
      );
    if (!code || code === "0x" || !same(keccak256(code), expected))
      throw Error(`${network} ${label} runtime does not match the manifest.`);
    if (this.manifest.chainId === 11155111) this.codes.set(key, code);
    return code;
  }

  /** Checks the pinned Multicall3 runtime on Sepolia. */
  async verifyReader() {
    if (this.manifest.chainId === 11155111)
      await this.runtime(reader.address, readerHash, "Multicall3");
  }

  /**
   * Reads storage words in the requested key order. On Sepolia, checks the response address, keys,
   * and any cached code hash before returning padded words.
   */
  async storageWords(address: Address, storageKeys: Hex[]) {
    if (this.manifest.chainId === 31337)
      return Promise.all(storageKeys.map((slot) => this.client.getStorageAt({ address, slot })));
    const proof = await this.client.getProof({ address, storageKeys });
    const cached = this.codes.get(address.toLowerCase());
    if (cached && !same(proof.codeHash, keccak256(cached)))
      throw Error("Contract runtime changed. Refresh onchain status.");
    if (!same(proof.address, address) || proof.storageProof?.length !== storageKeys.length)
      throw Error("Incomplete storage response.");
    return storageKeys.map((key) => {
      const row = proof.storageProof.find((item) => same(item.key, key));
      if (!row || row.value < 0n) throw Error("Invalid storage response.");
      return toHex(row.value, { size: 32 });
    });
  }

  /**
   * Verifies the RPC chain, pinned runtimes, router token and sponsor, and bundler EntryPoint. On
   * Sepolia, also checks the USDC proxy implementation. Returns runtimes for topology checks.
   */
  async preflight() {
    const m = this.manifest;
    if (m.chainId === 31337 && !m.moduleFactory)
      throw Error(
        "This local chain predates sponsored protection. Restart the disposable wallet testnet with npm run wallet:dev.",
      );
    const names = [
      "entryPoint",
      "singleton",
      "proxyFactory",
      "standardModule",
      "moduleSetup",
      "multiSend",
      "multiSendCallOnly",
      "signerFactory",
      "verifier",
      "moduleFactory",
      "routerImplementation",
      "guardImplementation",
      "delayImplementation",
      "paymaster",
      "token",
    ] as const;
    const [chain, codes, router, points, usdc] = await Promise.all([
      m.chainId === 11155111
        ? this.client.readContract({
            address: reader.address,
            abi: readerAbi,
            functionName: "getChainId",
          })
        : this.client.getChainId(),
      Promise.all(names.map((name) => this.runtime(m[name], m.hashes[name], name))),
      Promise.allSettled([
        this.read("router", m.routerImplementation, "PAYMASTER"),
        this.read("router", m.routerImplementation, "TOKEN"),
      ]),
      this.supportedEntryPoint ? [this.supportedEntryPoint] : this.rpc("eth_supportedEntryPoints"),
      m.chainId === 11155111 && m.tokenImplementation
        ? Promise.all([
            this.client.readContract({
              address: m.token,
              abi: usdcProxyAbi,
              functionName: "implementation",
            }),
            this.runtime(
              m.tokenImplementation,
              m.hashes.tokenImplementation,
              "USDC implementation",
            ),
          ])
        : undefined,
      this.verifyReader(),
    ]);
    if (BigInt(chain) !== BigInt(m.chainId)) throw Error("RPC chain changed. Refusing to sign.");
    const runtimes = new Map(names.map((name, i) => [m[name].toLowerCase(), codes[i]]));
    const [paymaster, token] = router;
    if (paymaster.status === "rejected") throw paymaster.reason;
    if (token.status === "rejected") throw token.reason;
    if (!same(paymaster.value, m.paymaster) || !same(token.value, m.token))
      throw Error("The shared router does not match the selected paymaster and token.");
    if (m.chainId === 11155111) {
      if (!usdc || !m.hashes.tokenImplementation)
        throw Error("Sepolia USDC implementation identity is missing from the manifest.");
      if (!same(usdc[0], m.tokenImplementation))
        throw Error("Sepolia USDC proxy implementation changed.");
    }
    if (!Array.isArray(points) || !points.some((a) => same(a, m.entryPoint)))
      throw Error("Bundler EntryPoint mismatch.");
    if (m.chainId === 11155111) this.supportedEntryPoint = m.entryPoint;
    return runtimes;
  }

  /** Creates a resident, user-verified passkey and resolves its signer address through the factory. */
  async enroll(label: string): Promise<Credential> {
    this.progress(`Create your ${label} passkey`);
    const c = await createWebAuthnCredential({
      name: `One vault ${label}`,
      rp: { id: location.hostname, name: "One vault — local research" },
      user: {
        id: crypto.getRandomValues(new Uint8Array(32)),
        name: `vault-${crypto.randomUUID()}`,
        displayName: `One vault ${label}`,
      },
      authenticatorSelection: {
        residentKey: "required",
        userVerification: "required",
      },
    });
    const signer = await this.read("signerFactory", this.manifest.signerFactory, "getSigner", [
      BigInt(sliceHex(c.publicKey, 0, 32)),
      BigInt(sliceHex(c.publicKey, 32, 64)),
      BigInt(this.manifest.verifier),
    ]);
    return { id: c.id, publicKey: c.publicKey, signer };
  }

  /** Extracts passkey public-key coordinates and the verifier argument for the signer factory. */
  signerArgs(c: Credential) {
    return [
      BigInt(sliceHex(c.publicKey, 0, 32)),
      BigInt(sliceHex(c.publicKey, 32, 64)),
      BigInt(this.manifest.verifier),
    ] as const;
  }

  /** Encodes Safe setup with one primary passkey signer and the standard module. */
  initialization(primary: Credential): Hex {
    const m = this.manifest;
    const setup = batch([
      {
        to: m.signerFactory,
        data: data("signerFactory", "createSigner", this.signerArgs(primary)),
      },
      {
        to: m.moduleSetup,
        data: data("setup", "enableModules", [[m.standardModule]]),
        operation: 1,
      },
    ]);
    return data("safe", "setup", [
      [primary.signer],
      1n,
      m.multiSend,
      encodeFunctionData({
        abi: parseAbi(["function multiSend(bytes)"]),
        functionName: "multiSend",
        args: [setup],
      }),
      m.standardModule,
      zeroAddress,
      0n,
      zeroAddress,
    ]);
  }

  /** Derives the counterfactual Safe address from the factory, initializer, and salt. */
  async predict(initializer: Hex, salt: Hex) {
    const m = this.manifest;
    const creation = await this.read("factory", m.proxyFactory, "proxyCreationCode");
    return getContractAddress({
      opcode: "CREATE2",
      from: m.proxyFactory,
      salt: keccak256(concatHex([keccak256(initializer), salt])),
      bytecode: concatHex([creation, padHex(m.singleton, { size: 32 })]),
    });
  }

  /** Checks the network, enrolls the primary passkey, and persists the undeployed wallet record. */
  async prepare(): Promise<WalletRecord> {
    await this.preflight();
    const primary = await this.enroll("primary");
    const salt = toHex(crypto.getRandomValues(new Uint8Array(32)));
    const initializer = this.initialization(primary);
    const safe = await this.predict(initializer, salt);
    const record: WalletRecord = {
      version: 2,
      chainId: this.manifest.chainId,
      safe,
      primary,
      salt,
      initializer,
    };
    this.persist(record);
    return record;
  }

  /**
   * Checks saved metadata against the active network, reviewed initializer, predicted Safe
   * address, and factory-derived signer addresses. Requires distinct primary and secondary
   * credentials.
   */
  async validateRecord(r: WalletRecord) {
    if (!parseRecord(JSON.stringify(r))) throw Error("Invalid saved wallet metadata.");
    if (r.chainId !== this.manifest.chainId)
      throw Error("Saved wallet belongs to a different network.");
    const m = this.manifest;
    if (
      r.secondary &&
      (same(r.secondary.signer, r.primary.signer) || r.secondary.id === r.primary.id)
    )
      throw Error("The secondary must be distinct from the primary.");
    const expected = this.initialization(r.primary);
    if (!same(expected, r.initializer))
      throw Error("Saved Safe initialization differs from the reviewed passkey setup.");
    const credentials = r.secondary ? [r.primary, r.secondary] : [r.primary];
    const [predicted, signers] = await Promise.all([
      this.predict(expected, r.salt),
      Promise.all(
        credentials.map((c) =>
          this.read("signerFactory", m.signerFactory, "getSigner", this.signerArgs(c)),
        ),
      ),
    ]);
    if (!credentials.every((c, i) => same(c.signer, signers[i])))
      throw Error("Saved passkey does not match its factory signer.");
    if (!same(predicted, r.safe))
      throw Error("Saved Safe address does not match its initialization.");
  }

  /**
   * Matches a pending UserOperation receipt against the onchain EntryPoint event before clearing
   * it. Keeps unresolved submissions pending and reports confirmed reverts after clearing the
   * journal.
   */
  async reconcile(r: WalletRecord, observed?: Awaited<ReturnType<Wallet["rpc"]>>) {
    if (!r.pending) return;
    const receipt = observed ?? (await this.rpc("eth_getUserOperationReceipt", [r.pending.hash]));
    if (!receipt)
      throw Error(
        "Submission is still unresolved. Refresh to check its receipt; no duplicate operation will be sent.",
      );
    const hash = r.pending.hash;
    if (
      !same(receipt.userOpHash, hash) ||
      !same(receipt.sender, r.safe) ||
      !same(receipt.paymaster, this.manifest.paymaster) ||
      !same(receipt.entryPoint, this.manifest.entryPoint) ||
      !receipt.receipt?.blockHash
    )
      throw Error("Bundler receipt does not match the pending operation.");
    const events = await readAfterInclusion(
      () =>
        this.client.getLogs({
          address: this.manifest.entryPoint,
          blockHash: receipt.receipt.blockHash,
          event: parseAbiItem(
            "event UserOperationEvent(bytes32 indexed userOpHash,address indexed sender,address indexed paymaster,uint256 nonce,bool success,uint256 actualGasCost,uint256 actualGasUsed)",
          ),
          args: {
            userOpHash: hash,
            sender: r.safe,
            paymaster: this.manifest.paymaster,
          },
          strict: true,
        }),
      (logs) => logs.length === 0,
    );
    if (
      events.length !== 1 ||
      !same(events[0].transactionHash, receipt.receipt.transactionHash) ||
      events[0].args.success !== receipt.success
    )
      throw Error("No matching EntryPoint event for the reported receipt.");
    delete r.pending;
    this.persist(r);
    if (receipt.success !== true)
      throw Error(`The operation reverted (${hash}). Your wallet can be checked and retried.`);
  }

  /**
   * Wraps a zero-value destination call in module calldata and submits it as a sponsored
   * operation.
   */
  async submit(
    r: WalletRecord,
    to: Address,
    call: Hex,
    operation: 0 | 1,
    label: string,
    factoryData?: Hex,
    signingModule: Address = this.manifest.standardModule,
    beforeBroadcast?: () => Promise<void>,
  ) {
    return this.submitOperation(
      r,
      data("module", "executeUserOpWithErrorString", [to, 0n, call, operation]),
      label,
      signingModule,
      { factoryData, beforeBroadcast },
    );
  }

  /** Reads the Safe’s EntryPoint nonce for key zero. */
  private entryPointNonce(safe: Address) {
    return this.client.readContract({
      address: this.manifest.entryPoint,
      abi: epAbi,
      functionName: "getNonce",
      args: [safe, 0n],
    });
  }

  /**
   * Obtains sponsorship, collects passkey approvals, and checks the EntryPoint hash. Runs any
   * final caller check before journaling the operation, broadcasting, and polling inclusion.
   */
  private async submitOperation(
    r: WalletRecord,
    callData: Hex,
    label: string,
    signingModule: Address,
    {
      nonce,
      factoryData,
      beforeBroadcast,
      approval,
    }: {
      nonce?: bigint;
      factoryData?: Hex;
      beforeBroadcast?: () => Promise<void>;
      approval?: TransferApproval;
    },
  ) {
    // Full-operation callers just verified this same record with inspect().
    if (!approval) await Promise.all([this.preflight(), this.validateRecord(r)]);
    await this.reconcile(r);
    this.progress(`${label} · preparing sponsorship`);
    const m = this.manifest;
    if (!!approval !== callData.startsWith(executeFullOp) || (approval && factoryData))
      throw Error("Unexpected operation for the selected signature route.");
    const placeholder = estimatePasskeySlot(r.primary.signer, maxProofBytes);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- This operation is assembled across sponsorship and signing.
    let op: any = {
      sender: r.safe,
      nonce: nonce ?? (await this.entryPointNonce(r.safe)),
      callData,
      callGasLimit: 11_000_000n,
      verificationGasLimit: 2_500_000n,
      preVerificationGas: 750_000n,
      maxFeePerGas: 2_000_000_000n,
      maxPriorityFeePerGas: 1_000_000_000n,
      signature: approval
        ? encodeAbiParameters(transferProofTypes, [
            placeholder,
            approval.requiresSecondary ? sliceHex(placeholder, 97) : "0x",
          ])
        : concatHex([toHex(0, { size: 12 }), placeholder]),
      ...(factoryData ? { factory: m.proxyFactory, factoryData } : {}),
    };
    const sponsorshipContext =
      m.chainId === 11155111 ? { sponsorshipPolicyId: m.sponsorshipPolicyId } : {};
    op = {
      ...op,
      ...providerFields(
        await this.rpc("pm_getPaymasterStubData", [
          op,
          m.entryPoint,
          toHex(m.chainId),
          sponsorshipContext,
        ]),
        "stub",
        m.paymaster,
      ),
    };
    const estimate = await operationGas(m.chainId, !!approval, async () =>
      providerFields(
        await this.rpc("eth_estimateUserOperationGas", [
          { paymasterVerificationGasLimit: 0n, ...op },
          m.entryPoint,
        ]),
        "gas",
        m.paymaster,
      ),
    );
    op = {
      ...op,
      ...estimate,
      verificationGasLimit: verificationGasForPasskey(
        estimate.verificationGasLimit as bigint,
        m.chainId,
        !factoryData && !approval,
      ),
      paymasterPostOpGasLimit: op.paymasterPostOpGasLimit,
      paymasterVerificationGasLimit:
        op.paymasterVerificationGasLimit ?? estimate.paymasterVerificationGasLimit,
    };
    if (!op.paymasterVerificationGasLimit)
      throw Error("Missing paymaster verification gas after estimation.");
    op = {
      ...op,
      ...providerFields(
        await this.rpc("pm_getPaymasterData", [
          op,
          m.entryPoint,
          toHex(m.chainId),
          sponsorshipContext,
        ]),
        "sponsor",
        m.paymaster,
      ),
    };
    if (!op.paymasterVerificationGasLimit) throw Error("Invalid final paymaster verification gas.");
    if (
      op.callGasLimit +
        op.verificationGasLimit +
        op.preVerificationGas +
        op.paymasterVerificationGasLimit +
        op.paymasterPostOpGasLimit >
      16_500_000n
    )
      throw Error("Operation exceeds the sponsored gas budget.");
    this.progress(`${label} · approve with your primary passkey`);
    /** Reads EntryPoint’s hash of the current packed UserOperation. */
    const entryPointHash = () =>
      this.client.readContract({
        address: m.entryPoint,
        abi: epAbi,
        functionName: "getUserOpHash",
        args: [toPackedUserOperation(op)],
      });
    const hash = approval
      ? getUserOperationHash({
          chainId: m.chainId,
          entryPointAddress: m.entryPoint,
          entryPointVersion: "0.7",
          userOperation: op,
        })
      : await entryPointHash();
    if (approval) {
      const domain = {
        // This protocol domain is fixed in the deployed router.
        name: "USDC Instant Send",
        version: "1",
        chainId: m.chainId,
        verifyingContract: signingModule,
      } as const;
      const fields = [
        { name: "userOpHash", type: "bytes32" },
        { name: "guard", type: "address" },
      ] as const;
      const message = { userOpHash: hash, guard: approval.guard };
      const digest = approval.delayAction
        ? hashTypedData({
            domain,
            primaryType: approval.delayAction.type,
            types: {
              [approval.delayAction.type]: [...fields, { name: "delay", type: "address" }],
            },
            message: { ...message, delay: approval.delayAction.address },
          })
        : hashTypedData({
            domain,
            types: {
              InstantSend: fields,
            },
            primaryType: "InstantSend",
            message,
          });
      const primary = await signPasskey(r.primary, digest);
      let secondary: Hex = "0x";
      if (approval.requiresSecondary) {
        if (!r.secondary) throw Error("Secondary passkey required for this send.");
        this.progress(label + " · approve with your secondary passkey");
        secondary = sliceHex(await signPasskey(r.secondary, digest), 97);
      }
      if (size(primary) > maxProofBytes || size(secondary) > maxProofBytes)
        throw Error("Passkey proof exceeds the sponsored estimate.");
      op.signature = encodeAbiParameters(transferProofTypes, [primary, secondary]);
    } else {
      const digest = await this.read("module", signingModule, "getOperationHash", [
        toPackedUserOperation(op),
      ]);
      const signature = concatHex([toHex(0, { size: 12 }), await signPasskey(r.primary, digest)]);
      if (size(signature) > size(op.signature))
        throw Error("Passkey proof exceeds the sponsored estimate.");
      op.signature = signature;
    }
    // Confirm the locally signed digest against EntryPoint in the final read batch.
    const [, confirmed] = await Promise.all([this.preflight(), approval ? entryPointHash() : hash]);
    if (!same(confirmed, hash)) throw Error("EntryPoint operation hash mismatch.");
    await beforeBroadcast?.();
    r.pending = { hash, label };
    this.persist(r);
    let returned;
    try {
      returned = await this.rpc("eth_sendUserOperation", [op, m.entryPoint]);
    } catch (error) {
      if (
        error instanceof RpcRejection &&
        [-32601, -32602, -32500, -32501, -32502, -32503, -32504, -32505, -32506, -32507].includes(
          error.code,
        )
      ) {
        delete r.pending;
        this.persist(r);
      }
      throw error;
    }
    if (!same(returned, hash)) throw Error("Bundler returned an unexpected operation hash.");
    this.progress(`${label} · confirming onchain`);
    const waits = m.chainId === 11155111 ? [12000, 12000, 16000, 20000] : Array(60).fill(1000);
    for (const wait of waits) {
      if (m.chainId === 11155111) await new Promise((resolve) => setTimeout(resolve, wait));
      const result = await this.rpc("eth_getUserOperationReceipt", [hash]);
      if (result) {
        await this.reconcile(r, result);
        return;
      }
      if (m.chainId === 31337) await new Promise((resolve) => setTimeout(resolve, wait));
    }
    throw Error("Still awaiting inclusion. Refresh to reconcile this operation.");
  }

  /** Deploys the predicted Safe through a sponsored factory operation if it has no code yet. */
  async create(r: WalletRecord) {
    await this.validateRecord(r);
    await this.reconcile(r);
    if (await this.client.getCode({ address: r.safe })) return;
    await this.submit(
      r,
      r.safe,
      "0x",
      0,
      "Create wallet",
      data("factory", "createProxyWithNonce", [
        this.manifest.singleton,
        r.initializer,
        BigInt(r.salt),
      ]),
    );
  }

  /**
   * Signs the exact Safe transaction at its current nonce, adds a secondary proof when requested,
   * and submits the encoded execTransaction call through the selected module.
   */
  async inner(
    r: WalletRecord,
    to: Address,
    call: Hex,
    operation: 0 | 1,
    label: string,
    signingModule = this.manifest.standardModule,
    secondary?: Credential,
    beforeBroadcast?: () => Promise<void>,
  ) {
    const nonce = await this.read("safe", r.safe, "nonce");
    const args = [to, 0n, call, operation, 0n, 0n, 0n, zeroAddress, zeroAddress];
    this.progress(`${label} · approve exact Safe transaction`);
    const digest = await this.read("safe", r.safe, "getTransactionHash", [...args, nonce]);
    let signature = await signPasskey(r.primary, digest);
    if (secondary) {
      this.progress("Approve the same transfer with your secondary passkey");
      const second = await signPasskey(secondary, digest);
      // signPasskey returns the canonical one-contract slot, length and payload.
      signature = encodeGuardContractSignatures(
        { address: r.primary.signer, payload: sliceHex(signature, 97) },
        { address: secondary.signer, payload: sliceHex(second, 97) },
      );
    }
    await this.submit(
      r,
      r.safe,
      data("safe", "execTransaction", [...args, signature]),
      0,
      label,
      undefined,
      signingModule,
      beforeBroadcast,
    );
  }

  /** Derives the router, Delay, and guard proxy addresses, deployment calldata, and runtime hashes. */
  async components(r: WalletRecord, implementation = this.manifest.guardImplementation) {
    const m = this.manifest;
    const nonce = BigInt(
      keccak256(
        encodeAbiParameters(
          [{ type: "uint256" }, { type: "address" }, { type: "uint256" }, { type: "bytes32" }],
          [BigInt(m.chainId), r.safe, BigInt(r.version), r.salt],
        ),
      ),
    );
    /** Derives a Zodiac proxy and encodes its factory deployment call. */
    const proxy = (implementation: Address, init: Hex) => ({
      ...zodiacModuleProxy(m.moduleFactory, implementation, init, nonce),
      calldata: data("moduleFactory", "deployModule", [implementation, init, nonce]),
    });
    const router = proxy(m.routerImplementation, data("router", "initializeProxy", [r.safe]));
    const delay = proxy(
      m.delayImplementation,
      data("delay", "setUp", [
        encodeAbiParameters(
          [
            { type: "address" },
            { type: "address" },
            { type: "address" },
            { type: "uint256" },
            { type: "uint256" },
          ],
          [r.safe, r.safe, r.safe, 120n, 600n],
        ),
      ]),
    );
    const guard = proxy(
      implementation,
      data("guard", "initializeProxy", [r.safe, r.primary.signer, delay.address, router.address]),
    );
    return {
      router,
      delay,
      guard,
      hashes: {
        router: router.runtimeHash,
        guard: guard.runtimeHash,
        delay: delay.runtimeHash,
        safe: keccak256(artifacts.proxy.deployedBytecode as Hex),
        standardModule: m.hashes.standardModule,
      },
    };
  }

  /**
   * Checks the expected pre-install or installed Safe topology using the SDK verifier. Reuses
   * inspected runtimes and storage slots when supplied.
   */
  async topology(
    r: WalletRecord,
    c: Awaited<ReturnType<Wallet["components"]>>,
    phase: "before" | "after",
    guardPin = {
      address: this.manifest.guardImplementation,
      hash: this.manifest.hashes.guardImplementation,
    },
    inspected?: { runtimes: Map<string, Hex>; slots: Promise<(Hex | undefined)[]> },
  ) {
    return verifySafe4337RouteTopology(
      {
        safe: r.safe,
        primary: r.primary.signer,
        standardModule: this.manifest.standardModule,
        entryPoint: this.manifest.entryPoint,
        multiSendCallOnly: this.manifest.multiSendCallOnly,
        router: c.router.address,
        delay: c.delay.address,
        guard: c.guard.address,
        hashes: c.hashes,
        proxies: {
          token: this.manifest.token,
          paymaster: this.manifest.paymaster,
          implementations: {
            router: {
              address: this.manifest.routerImplementation,
              hash: this.manifest.hashes.routerImplementation,
            },
            guard: guardPin,
            delay: {
              address: this.manifest.delayImplementation,
              hash: this.manifest.hashes.delayImplementation,
            },
          },
        },
        client: {
          /** Supplies runtime bytes from the inspection, pinned proxy check, or RPC. */
          getBytecode: async ({ address }) => {
            const code = inspected?.runtimes.get(address.toLowerCase());
            if (code) return code;
            const proxy = (["router", "delay", "guard"] as const).find((name) =>
              same(c[name].address, address),
            );
            return inspected && proxy && this.manifest.chainId === 11155111
              ? this.runtime(address, c.hashes[proxy], proxy)
              : this.client.getCode({ address });
          },

          /** Reuses inspected Safe slots when available and reads other slots from RPC. */
          getStorageAt: async ({ address, slot }) => {
            const index = Object.values<Hex>(SLOT).indexOf(slot);
            if (inspected && same(address, r.safe) && index >= 0)
              return (await inspected.slots)[index + 1]; // singleton precedes guard slots
            return this.client.getStorageAt({ address, slot });
          },

          /** Forwards the verifier’s runtime ABI and contract read arguments to the RPC client. */
          // eslint-disable-next-line @typescript-eslint/no-explicit-any -- The SDK verifier supplies a runtime ABI.
          readContract: (args) => this.client.readContract(args as any),
        },
      },
      phase,
    );
  }

  // The pinned ZodiacCoreCompat fixture stores its linked module list in slot 3.
  /** Checks that the Safe is Delay’s sole upstream module in the linked list. */
  async delayUpstream(delay: Address, safe: Address) {
    const slots = [SENTINEL, safe].map((address) =>
      keccak256(encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [address, 3n])),
    );
    const [first, last] = await this.storageWords(delay, slots);
    return same(first, padHex(safe)) && same(last, padHex(SENTINEL));
  }

  /**
   * Checks the live USDC limits, signer, recipients, Delay settings, and route-only configuration
   * against the saved wallet profile.
   */
  async policy(r: WalletRecord, c: Awaited<ReturnType<Wallet["components"]>>) {
    if (!r.secondary) return false;
    const g = c.guard.address,
      d = c.delay.address;
    const [
      p,
      s,
      e,
      tokens,
      recipients,
      upstream,
      cooldown,
      expiration,
      config,
      frozen,
      maintenance,
      routeTargets,
      routed,
    ] = await Promise.all([
      this.read("guard", g, "assetPolicy", [this.manifest.token]),
      this.read("guard", g, "safeContractSecondary"),
      this.read("guard", g, "ecdsaSecondary"),
      this.read("guard", g, "getConfiguredTokens"),
      this.read("guard", g, "getPolicyRecipients", [this.manifest.token]),
      this.delayUpstream(d, r.safe),
      this.read("delay", d, "txCooldown"),
      this.read("delay", d, "txExpiration"),
      this.read("guard", g, "config"),
      this.read("guard", g, "frozen"),
      this.read("guard", g, "maintenance"),
      this.read("guard", g, "getRouteOnlyTargets"),
      this.read("guard", g, "routeOnlyTarget", [this.manifest.token]),
    ]);
    return (
      policyMatches(p, s, r.secondary.signer) &&
      same(e[0], zeroAddress) &&
      !e[2] &&
      tokens.length === 1 &&
      same(tokens[0], this.manifest.token) &&
      !!r.recipients?.length &&
      recipients.length === r.recipients.length &&
      r.recipients.every((address, i) => same(address, recipients[i])) &&
      upstream &&
      cooldown === 120n &&
      expiration === 600n &&
      config[5] === 0n &&
      !frozen &&
      same(maintenance, zeroAddress) &&
      routeTargets.length === 1 &&
      same(routeTargets[0], this.manifest.token) &&
      routed === true
    );
  }

  // Display only. Signing and explicit refresh always use inspect().
  /**
   * Opens a Sepolia display preview when both guard slots match. Falls back to full status
   * otherwise.
   */
  async open(r: WalletRecord) {
    if (this.manifest.chainId !== 11155111 || r.pending || !r.secondary || !r.recipients?.length)
      return this.status(r);
    if (r.chainId !== this.manifest.chainId)
      throw Error("Saved wallet belongs to a different chain.");
    const { guard } = await this.components(r);
    const [chain, slots] = await Promise.all([
      this.client.getChainId(),
      this.storageWords(r.safe, [SLOT.guard, SLOT.moduleGuard]),
      this.verifyReader(),
    ]);
    if (chain !== this.manifest.chainId) throw Error("RPC chain changed. Refusing to open wallet.");
    if (slots.every((word) => same(word, padHex(guard.address))))
      return ["preview", undefined] as const;
    // Incomplete installation or an older guard needs full classification.
    return this.status(r);
  }

  /**
   * Returns wallet classification and USDC balance, optionally discarding cached verification.
   * Reconciles pending operations before reading the balance.
   */
  async status(r: WalletRecord, refresh = false) {
    if (refresh) this.clearVerification(r);
    // When a receipt is unresolved, read the balance only after reconciliation.
    if (r.pending) return [await this.inspect(r), await this.tokenBalance(r.safe)] as const;
    return Promise.all([this.inspect(r), this.tokenBalance(r.safe)]);
  }

  /**
   * Checks saved metadata, network, Safe runtime, topology, and policy to classify wallet state.
   * Reconciles pending submissions and caches verified protection on Sepolia.
   */
  async inspect(r: WalletRecord): Promise<WalletState> {
    await this.restoreVerification(r);
    const verified = Promise.all([
      this.preflight(),
      this.verifiedRecord === this.recordKey(r) ? Promise.resolve() : this.validateRecord(r),
    ]);
    if (r.pending) {
      await verified;
      await this.reconcile(r);
    }
    const storage = this.storageWords(r.safe, [toHex(0, { size: 32 }), ...Object.values(SLOT)]);
    const cachedSafe = this.codes.get(r.safe.toLowerCase());
    const c = await this.components(r);
    /** Checks the installed topology and spending policy in parallel. */
    const checkProtection = (runtimes: Map<string, Hex>) =>
      Promise.all([
        this.topology(r, c, "after", undefined, { runtimes, slots: storage }),
        this.policy(r, c),
      ]);
    // Once the proxy runtimes are known, schedule all live getters in one Multicall.
    const warm = cachedSafe && this.codes.has(c.guard.address.toLowerCase());
    const [code, [singleton, ...slots], [runtimes], protection] = await Promise.all([
      cachedSafe ?? this.client.getCode({ address: r.safe }),
      storage,
      verified,
      warm ? checkProtection(this.codes) : undefined,
    ]);
    if (!code || code === "0x") return "undeployed";
    if (
      !same(keccak256(code), keccak256(artifacts.proxy.deployedBytecode as Hex)) ||
      !singleton ||
      !same(`0x${singleton.slice(-40)}`, this.manifest.singleton)
    )
      return "blocked";
    const values = slots.map((x) => (x ? `0x${x.slice(-40)}` : ""));
    if (
      same(values[0], this.manifest.standardModule) &&
      same(values[1], zeroAddress) &&
      same(values[2], zeroAddress)
    ) {
      const [owners, threshold, [modules, next]] = await Promise.all([
        this.read("safe", r.safe, "getOwners"),
        this.read("safe", r.safe, "getThreshold"),
        this.read("safe", r.safe, "getModulesPaginated", [SENTINEL, 10n]),
      ]);
      return owners.length === 1 &&
        same(owners[0], r.primary.signer) &&
        threshold === 1n &&
        modules.length === 1 &&
        same(modules[0], this.manifest.standardModule) &&
        same(next, SENTINEL)
        ? "ordinary"
        : "blocked";
    }
    if (this.manifest.chainId === 11155111) this.codes.set(r.safe.toLowerCase(), code);
    runtimes.set(r.safe.toLowerCase(), code);
    // The full topology verifier also checks owners, threshold and modules.
    if (this.manifest.chainId === 11155111 && same(values[1], values[2])) {
      const previous = await this.components(r, previousGuard.address);
      if (same(values[1], previous.guard.address)) {
        const verified = await this.topology(r, previous, "after", previousGuard, {
          runtimes,
          slots: storage,
        });
        return verified.ok ? "previous" : "blocked";
      }
    }
    if (!same(values[1], c.guard.address) || !same(values[2], c.guard.address)) return "blocked";
    const [topology, policy] = protection ?? (await checkProtection(runtimes));
    if (topology.ok && policy) this.saveVerification(r);
    return topology.ok && policy ? "enabled" : "blocked";
  }

  /** Reads the Safe’s USDC balance in base units, optionally at a fixed block. */
  async tokenBalance(safe: Address, blockNumber?: bigint) {
    return this.client.readContract({
      address: this.manifest.token,
      abi: erc20Abi,
      functionName: "balanceOf",
      args: [safe],
      blockNumber,
    });
  }

  /**
   * Rechecks protection, balance, and live tier before signing a protected USDC transfer. Requires
   * an activated recipient for delayed withdrawals and returns the submitted tier.
   */
  async send(
    r: WalletRecord,
    recipient: string,
    text: string,
    reviewedTier?: "base" | "step-up" | "delayed",
  ) {
    const problem = recipientError(recipient, r.safe);
    if (problem || !isAddress(recipient)) throw Error(problem || "Invalid recipient.");
    const amount = tokenAmount(text);
    const components = await this.components(r);
    const status = this.inspect(r);
    if (r.pending) await status;
    const listed = r.recipients?.some((address) => same(address, recipient));
    const [state, nonce, readyAt, spend, timestamp, balance] = await Promise.all([
      status,
      this.entryPointNonce(r.safe),
      listed
        ? this.read("guard", components.guard.address, "recipientReadyAt", [
            this.manifest.token,
            recipient,
          ])
        : undefined,
      this.read("guard", components.guard.address, "spendState", [this.manifest.token]),
      this.manifest.chainId === 11155111
        ? this.client.readContract({
            address: reader.address,
            abi: readerAbi,
            functionName: "getCurrentBlockTimestamp",
          })
        : this.client.getBlock({ blockTag: "pending" }).then((block) => block.timestamp),
      this.tokenBalance(r.safe),
    ]);
    if (state !== "enabled") throw Error("Enable protected USDC transfers in Settings first.");
    if (balance < amount) throw Error("Insufficient USDC balance.");
    const tier = transferTier(amount, dailyUsage(spend, timestamp));
    if (reviewedTier && tier !== reviewedTier)
      throw Error("Daily usage changed. Review the updated transfer tier.");
    if (tier !== "base" && !r.secondary) throw Error("Secondary passkey is required.");
    if (tier === "delayed") {
      if (!listed) throw Error("Use the approved recipient for delayed withdrawals.");
      if (!readyAt || timestamp < readyAt)
        throw Error("Delayed withdrawals require 24 hours of approval.");
    }
    const sendData = transferOperation(
      components.guard.address,
      this.manifest.token,
      recipient,
      amount,
      { base: 0, "step-up": 1, delayed: 2 }[tier],
      timestamp,
    );
    await this.submitOperation(
      r,
      sendData,
      `${tier === "delayed" ? "Queue" : "Send"} ${formatTokenAmount(amount)} USDC`,
      components.router.address,
      {
        nonce,
        approval: {
          guard: components.guard.address,
          requiresSecondary: tier !== "base",
          delayAction:
            tier === "delayed"
              ? { type: "QueueWithdrawal", address: components.delay.address }
              : undefined,
        },
      },
    );
    return tier;
  }

  /**
   * Reads instant usage, recipient activation, and the verified Delay queue at the supplied block.
   * Returns daily delayed usage and includes a balance on Sepolia.
   */
  async spending(
    r: WalletRecord,
    guard: Address,
    delay: Address,
    blockNumber: bigint,
    now: bigint,
  ) {
    const recipients = r.recipients;
    if (!recipients?.length) throw Error("Missing approved USDC recipient.");
    const [balance, readyAt, spend, { head, queue }] = await Promise.all([
      this.manifest.chainId === 11155111 ? this.tokenBalance(r.safe, blockNumber) : undefined,
      Promise.all(
        recipients.map((recipient) =>
          this.client.readContract({
            address: guard,
            abi: parseAbi(["function recipientReadyAt(address,address) view returns(uint256)"]),
            functionName: "recipientReadyAt",
            args: [this.manifest.token, recipient],
            blockNumber,
          }),
        ),
      ),
      this.client.readContract({
        address: guard,
        abi: parseAbi(["function spendState(address) view returns(uint256,uint256,uint256)"]),
        functionName: "spendState",
        args: [this.manifest.token],
        blockNumber,
      }),
      readQueue(this.client, delay, this.manifest.token, recipients, blockNumber),
    ]);
    // Delay increments txNonce on every execution. A zero head rules out any history.
    const delayed =
      head === 0n
        ? 0n
        : await delayedUsage(
            this.client,
            r.safe,
            delay,
            this.manifest.token,
            recipients,
            blockNumber,
            now,
          );
    return { ...dailyUsage(spend, now), balance, queue, delayed, readyAt };
  }

  /**
   * Cancels or executes the selected Delay queue head after checking it before approval and
   * broadcast. Execution requires a ready withdrawal. Cancellation requires both passkeys.
   */
  async manageWithdrawal(r: WalletRecord, selected: Queued, action: "execute" | "cancel") {
    if ((await this.inspect(r)) !== "enabled" || !r.secondary)
      throw Error("Verify the protected USDC wallet first.");
    const c = await this.components(r);
    const recipients = r.recipients;
    if (!recipients?.length) throw Error("Missing approved USDC recipient.");
    /** Checks that the selected nonce and hash are still at the head and execution is timely. */
    const checkHead = async () => {
      const [block, pending] = await Promise.all([
        this.client.getBlock(),
        this.client.getBlock({ blockTag: "pending" }),
      ]);
      const {
        queue: [head],
      } = await readQueue(
        this.client,
        c.delay.address,
        this.manifest.token,
        recipients,
        block.number,
      );
      if (!head || head.nonce !== selected.nonce || head.hash !== selected.hash)
        throw Error("The queue head changed. Refresh the wallet.");
      if (action === "execute" && queueStatus(head, pending.timestamp) !== "ready")
        throw Error("The withdrawal is outside its execution window.");
      return head;
    };
    const head = await checkHead();
    /** Repeats queue-head and timing checks immediately before broadcast. */
    const recheck = async () => {
      await checkHead();
    };
    if (action === "cancel") {
      const block = await this.client.getBlock({ blockTag: "pending" });
      await this.submitOperation(
        r,
        transferOperation(
          c.guard.address,
          this.manifest.token,
          head.recipient,
          head.amount,
          3,
          block.timestamp,
          head.nonce,
        ),
        `Cancel withdrawal #${head.nonce} · ${formatTokenAmount(head.amount)} USDC`,
        c.router.address,
        {
          approval: {
            guard: c.guard.address,
            requiresSecondary: true,
            delayAction: { type: "CancelWithdrawal", address: c.delay.address },
          },
          beforeBroadcast: recheck,
        },
      );
    } else {
      await this.submit(
        r,
        c.delay.address,
        data("delay", "executeNextTx", [this.manifest.token, 0n, head.calldata, 0]),
        0,
        `Execute withdrawal #${head.nonce}`,
        undefined,
        c.router.address,
        recheck,
      );
    }
  }

  /**
   * Installs protection on an eligible ordinary Safe, resuming from verified onchain
   * prerequisites. Persists the recipient list and distinct secondary credential, then verifies
   * installation.
   */
  async enable(r: WalletRecord, recipients: string[]) {
    const state = await this.inspect(r);
    if (state === "enabled") return;
    if (state !== "ordinary") throw Error("This Safe is not eligible for installation.");
    const problem = listError(recipients, r.safe);
    if (problem) throw Error(problem);
    if (
      r.recipients &&
      (r.recipients.length !== recipients.length ||
        r.recipients.some((address, i) => !same(address, recipients[i])))
    )
      throw Error("Continue with the original withdrawal recipients.");
    r.recipients = recipients.map((address) => getAddress(address));
    this.persist(r);
    if (!r.secondary) {
      r.secondary = await this.enroll("secondary");
      if (same(r.secondary.signer, r.primary.signer) || r.secondary.id === r.primary.id)
        throw Error("Use a distinct secondary passkey.");
      this.persist(r);
    }
    const c = await this.components(r);
    const m = this.manifest;
    const calls: { to: Address; value: bigint; data: Hex; operation: 0 }[] = [];
    /** Adds a zero-value call to the current setup batch. */
    const add = (to: Address, calldata: Hex) =>
      calls.push({ to, value: 0n, data: calldata, operation: 0 });

    /** Submits the setup batch through MultiSendCallOnly and clears it after success. */
    const submitBatch = async (label: string) => {
      const calldata = encodeFunctionData({
        abi: parseAbi(["function multiSend(bytes)"]),
        functionName: "multiSend",
        args: [encodeCallOnlyBatch(calls)],
      });
      try {
        await this.inner(r, m.multiSendCallOnly, calldata, 1, label);
      } catch (error) {
        if (error instanceof RpcRejection && !r.pending)
          throw Error(
            `The provider rejected sponsored setup. Protection is still off. Your setup is saved. ${error.message.replace(/0x[0-9a-f]{64,}/gi, "(contract revert)")}`,
          );
        throw error;
      }
      calls.length = 0;
    };
    const components = ["router", "delay", "guard"] as const;
    // The guard binds the initialized router. No clone is enabled until installation.
    for (const name of components) {
      const { address, runtimeHash, calldata } = c[name];
      const existing = await this.client.getCode({ address });
      if (existing && existing !== "0x") {
        if (!same(keccak256(existing), runtimeHash))
          throw Error(`Unexpected ${name} runtime. Setup stopped.`);
        continue;
      }
      add(m.moduleFactory, calldata);
    }
    if (calls.length) await submitBatch("Set up protection contracts");
    for (const name of components) {
      const { address, runtimeHash } = c[name];
      const code = await readAfterInclusion(
        () => this.client.getCode({ address }),
        (value) => !value || value === "0x",
      );
      if (!code || code === "0x" || !same(keccak256(code), runtimeHash))
        throw Error(`Cannot verify ${name} deployment. Refresh before continuing.`);
    }
    if (!(await this.client.getCode({ address: r.secondary.signer })))
      add(m.signerFactory, data("signerFactory", "createSigner", this.signerArgs(r.secondary)));
    // This batch is atomic; interrupted prerequisite transactions resume from onchain state.
    let prepared = false;
    try {
      prepared = (await this.topology(r, c, "before")).ok && (await this.policy(r, c));
    } catch {
      /* undeployed components */
    }
    if (!prepared) {
      add(
        c.guard.address,
        data("guard", "setAssetPolicy", [m.token, X, Y, X, Y, r.recipients, ANY_INSTANT]),
      );
      add(c.guard.address, data("guard", "addRouteOnlyTarget", [m.token]));
      add(
        c.guard.address,
        data("guard", "configureSafeContractSecondary", [r.secondary.signer, true]),
      );
      add(c.delay.address, data("delay", "enableModule", [r.safe]));
      await submitBatch("Prepare tiered spending");
    }
    const before = await this.topology(r, c, "before");
    if (!before.ok || !(await this.policy(r, c)))
      throw Error(`Installation prerequisites mismatch: ${before.failures.join(", ")}`);
    const install = buildSafe4337RouteInstall({
      safe: r.safe,
      standardModule: m.standardModule,
      router: c.router.address,
      delay: c.delay.address,
      guard: c.guard.address,
      multiSendCallOnly: m.multiSendCallOnly,
    });
    await this.inner(r, install.to, install.data, install.operation, "Enable tiered spending");
    if ((await this.inspect(r)) !== "enabled")
      throw Error("Installation receipt arrived, but policy verification failed.");
  }
}
