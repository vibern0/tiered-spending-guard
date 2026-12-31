import release from "./sepolia-release.json";
import { isAddress } from "viem";
import { isLocalWalletTest } from "../../walletNetwork";

const chainId = 11155111;
const entryPoint = "0x0000000071727De22E5E9d8BAf0edAc6f37da032";
const addresses = {
  singleton: "0xFf51A5898e281Db6DfC7855790607438dF2ca44b",
  proxyFactory: "0x14F2982D601c9458F93bd70B218933A6f8165e7b",
  standardModule: "0x75cf11467937ce3F2f357CE24ffc3DBF8fD5c226",
  moduleSetup: "0x2dd68b007B46fBe91B9A7c3EDa5A7a1063cB5b47",
  multiSend: "0x218543288004CD07832472D464648173c77D7eB7",
  multiSendCallOnly: "0xA83c336B20401Af773B6219BA5027174338D1836",
  signerFactory: "0xF7488fFbe67327ac9f37D5F722d83Fc900852Fbf",
  verifier: "0xc2b78104907F722DABAc4C69f826a522B2754De4",
  token: "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238",
  tokenImplementation: "0xDa317C1d3E835dD5F1BE459006471aCAA1289068",
} as const;
const hashes = {
  entryPoint: "0x8db5ff695839d655407cc8490bb7a5d82337a86a6b39c3f0258aa6c3b582fc58",
  singleton: "0xdda019cbd7c867a533a2a86e5c53434fdc50b13122b5a5ddb4a8df61b31c20f2",
  proxyFactory: "0x967dae4cda22b0c9ef7f31b010bdc1ceb0af9904b0c3dc060b5302e4c18a4529",
  standardModule: "0x2aea997c4e3cf0e2f333025372e219abcfde81c21fc2f8fb066414a5685dd3e0",
  moduleSetup: "0xaf2d170bb766d2773c3fa88717f5b3599827478074d3767d1dee55e5c2f3fbcb",
  multiSend: "0xca1147a12963172a93910c5cb2bfa5ad0e941c7f03fc7eb017dd06a8ea4e5604",
  multiSendCallOnly: "0xcdbdcec38d2f1c7d961b0029ff8416b7e86e9974d6f0e9c9580c7d17fcfb6663",
  signerFactory: "0xbe9db61b4ee533cb4b1136ef244141db4ca3b7867b44d154db9faeb22f39d7bb",
  verifier: "0x3cd725b6ba67b40b7979190c41a015e82cf21e098eb61832ba623f8538bab7fc",
  token: "0xcd3f29e2ea9c61dadd48bfeaf8b2884b6de9dfee7bf45329452c4c33d0868ceb",
  tokenImplementation: "0xf4898b096a273d86cda13cce6503404da4005565fae6026a94919b231229d85b",
} as const;
const readMethods = new Set([
  "eth_chainId",
  "eth_blockNumber",
  "eth_getCode",
  "eth_call",
  "eth_getBalance",
  "eth_getStorageAt",
  "eth_getTransactionCount",
  "eth_estimateGas",
  "eth_getLogs",
  "eth_getTransactionReceipt",
  "eth_getBlockByHash",
  "eth_getBlockByNumber",
  "eth_gasPrice",
  "eth_maxPriorityFeePerGas",
  "eth_feeHistory",
  "eth_getProof",
]);
const bundlerMethods = new Set([
  "eth_supportedEntryPoints",
  "eth_getUserOperationReceipt",
  "eth_getUserOperationByHash",
  "eth_estimateUserOperationGas",
  "eth_sendUserOperation",
  "pm_getPaymasterStubData",
  "pm_getPaymasterData",
]);
const paymasterMethods = new Set(["pm_getPaymasterStubData", "pm_getPaymasterData"]);
const rpcMethods = new Set([...readMethods, ...bundlerMethods]);

export class ConfigurationError extends Error {}

function required(name: string) {
  const value = process.env[name]?.trim();
  if (!value) throw new ConfigurationError(`Set ${name} in the server environment.`);
  return value;
}

function upstream(name: string) {
  const value = required(name);
  if (!URL.canParse(value)) throw new ConfigurationError(`Invalid URL for ${name}.`);
  const url = new URL(value);
  if (
    url.protocol !== "https:" &&
    !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
  )
    throw new ConfigurationError(`${name} must use HTTPS (or a local development endpoint).`);
  return url.toString();
}

function configuration() {
  if (isLocalWalletTest())
    throw new ConfigurationError("Sepolia is unavailable in the local browser test fixture.");
  const rpcEndpoint = upstream("STATIC_WALLET_SEPOLIA_RPC_URL");
  const bundlerEndpoint = upstream("STATIC_WALLET_SEPOLIA_BUNDLER_URL");
  // Pimlico EntryPoint 0.7 on Sepolia, verified at finalized block 0xbc76b6.
  const custom =
    process.env.STATIC_WALLET_SEPOLIA_PAYMASTER_ADDRESS !== undefined ||
    process.env.STATIC_WALLET_SEPOLIA_PAYMASTER_RUNTIME_HASH !== undefined;
  const paymaster = custom
    ? required("STATIC_WALLET_SEPOLIA_PAYMASTER_ADDRESS")
    : "0x777777777777AeC03fd955926DbF81597e66834C";
  const paymasterHash = custom
    ? required("STATIC_WALLET_SEPOLIA_PAYMASTER_RUNTIME_HASH")
    : "0x337b6e1b6c2167c0528c5240c028ead407c673595b2820029b69741b76d98fbc";
  const sponsorshipPolicyId = required("STATIC_WALLET_SEPOLIA_SPONSORSHIP_POLICY_ID");
  const recipient = process.env.STATIC_WALLET_SEPOLIA_RECIPIENT?.trim() || undefined;
  if (!isAddress(paymaster) || !/^0x[0-9a-f]{64}$/i.test(paymasterHash))
    throw new ConfigurationError("Sepolia paymaster address or reviewed runtime hash is invalid.");
  if (sponsorshipPolicyId.length > 200 || /[\u0000-\u001f\u007f]/.test(sponsorshipPolicyId))
    throw new ConfigurationError("Sepolia sponsorship policy ID is invalid.");
  if (recipient && (!isAddress(recipient) || /^0x0{40}$/.test(recipient)))
    throw new ConfigurationError("Sepolia test recipient must be a nonzero address.");
  return {
    rpcEndpoint,
    bundlerEndpoint,
    sponsorshipPolicyId,
    manifest: {
      chainId,
      rpcUrl: "/api/sepolia/rpc",
      bundlerUrl: "/api/sepolia/rpc",
      entryPoint,
      ...addresses,
      ...release,
      paymaster,
      sponsorshipPolicyId,
      recipient,
      hashes: { ...hashes, ...release.hashes, paymaster: paymasterHash },
    },
  };
}

function errorResponse(id: unknown, status: number, code: number, message: string) {
  return Response.json(
    { jsonrpc: "2.0", id: id ?? null, error: { code, message } },
    {
      status,
      headers: { "cache-control": "no-store" },
    },
  );
}

export function getSepoliaManifest() {
  return configuration().manifest;
}

export async function forwardSepoliaRpc(request: Request) {
  const origin = request.headers.get("origin");
  try {
    const requestOrigin = origin ? new URL(origin) : undefined;
    const host = request.headers.get("host")?.toLowerCase();
    const forwardedProtocol = request.headers.get("x-forwarded-proto")?.split(",", 1)[0]?.trim();
    const requestProtocol = forwardedProtocol
      ? `${forwardedProtocol}:`
      : new URL(request.url).protocol;
    if (
      !requestOrigin ||
      !host ||
      requestOrigin.host.toLowerCase() !== host ||
      requestOrigin.protocol !== requestProtocol
    )
      return errorResponse(null, 403, -32600, "Same-origin wallet requests only");
  } catch {
    return errorResponse(null, 403, -32600, "Same-origin wallet requests only");
  }

  let raw: string;
  try {
    const reader = request.body?.getReader();
    if (!reader) return errorResponse(null, 400, -32600, "Request body is required");
    const parts: Uint8Array[] = [];
    let length = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 1_000_000) {
        await reader.cancel();
        return errorResponse(null, 413, -32600, "Request too large");
      }
      parts.push(value);
    }
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const part of parts) {
      bytes.set(part, offset);
      offset += part.byteLength;
    }
    raw = new TextDecoder().decode(bytes);
  } catch {
    return errorResponse(null, 400, -32700, "Invalid request body");
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- The parsed payload is checked below before forwarding.
  let body: any;
  try {
    body = JSON.parse(raw);
  } catch {
    return errorResponse(null, 400, -32700, "Invalid JSON");
  }
  if (Array.isArray(body)) {
    if (!body.length || body.length > 64)
      return errorResponse(null, 400, -32600, "Invalid read batch size");
    const ids = new Set<number>();
    for (const item of body) {
      if (
        item?.jsonrpc !== "2.0" ||
        !readMethods.has(item.method) ||
        !Number.isSafeInteger(item.id) ||
        ids.has(item.id) ||
        (item.params !== undefined && !Array.isArray(item.params))
      )
        return errorResponse(null, 400, -32600, "Invalid read batch");
      ids.add(item.id);
      item.params ??= [];
    }
    // A single JSON-RPC error cannot be correlated to a batch by the client.
    const batchError = (status: number, code: number, message: string) =>
      Response.json(
        [...ids].map((id) => ({ jsonrpc: "2.0", id, error: { code, message } })),
        {
          status,
          headers: { "cache-control": "no-store" },
        },
      );
    try {
      const { rpcEndpoint } = configuration();
      const replies = [];
      const signal = AbortSignal.timeout(30_000);
      // A provider can throttle individual reads inside an HTTP 200 response.
      // Keep successful responses by ID, retry only missing throttled reads once.
      for (let start = 0; start < body.length; start += 16) {
        let pending = body.slice(start, start + 16);
        for (let attempt = 0; pending.length; attempt++) {
          if (attempt > 1)
            return batchError(429, -32005, "Sepolia read limit reached. Wait before refreshing.");
          if (start || attempt)
            await new Promise((resolve) => setTimeout(resolve, attempt ? 2200 : 1100));
          if (request.signal.aborted) throw Error();
          const response = await fetch(rpcEndpoint, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(pending),
            signal,
            cache: "no-store",
            redirect: "error",
          });
          if (response.status === 429) continue;
          if (!response.ok) throw Error();
          const results = await response.json();
          if (!Array.isArray(results) || results.length !== pending.length) throw Error();
          const missing = new Set(pending.map((item: { id: number }) => item.id));
          const seen = new Set<number>();
          for (const result of results) {
            if (result?.code === -32005 && result.id == null) continue;
            if (
              result?.jsonrpc !== "2.0" ||
              !missing.has(result.id) ||
              seen.has(result.id) ||
              "result" in result === "error" in result
            )
              throw Error();
            seen.add(result.id);
            if (result.error?.code === -32005) continue;
            missing.delete(result.id);
            replies.push(result);
          }
          pending = pending.filter((item: { id: number }) => missing.has(item.id));
        }
      }
      return Response.json(replies, { headers: { "cache-control": "no-store" } });
    } catch {
      return batchError(502, -32000, "Could not verify Sepolia batch response");
    }
  }
  // viem omits params for reads that take no arguments.
  if (
    body?.params === undefined &&
    [
      "eth_chainId",
      "eth_blockNumber",
      "eth_gasPrice",
      "eth_maxPriorityFeePerGas",
      "eth_supportedEntryPoints",
    ].includes(body?.method)
  )
    body.params = [];
  if (
    !body ||
    body.jsonrpc !== "2.0" ||
    typeof body.method !== "string" ||
    !Array.isArray(body.params)
  )
    return errorResponse(body?.id, 400, -32600, "Invalid JSON-RPC request");
  if (!rpcMethods.has(body.method))
    return errorResponse(body.id, 403, -32601, "Method is not available through the wallet server");

  let config: ReturnType<typeof configuration>;
  try {
    config = configuration();
  } catch {
    return errorResponse(
      body.id,
      503,
      -32000,
      "Sepolia provider is not configured on this wallet server",
    );
  }
  if (["eth_sendUserOperation", "eth_estimateUserOperationGas"].includes(body.method)) {
    if (
      body.params.length !== 2 ||
      typeof body.params[1] !== "string" ||
      body.params[1].toLowerCase() !== entryPoint.toLowerCase()
    )
      return errorResponse(body.id, 400, -32602, "EntryPoint does not match the pinned profile");
  }
  if (paymasterMethods.has(body.method)) {
    let requestedChain: bigint;
    try {
      requestedChain = BigInt(body.params[2]);
    } catch {
      requestedChain = 0n;
    }
    if (
      typeof body.params[1] !== "string" ||
      body.params[1].toLowerCase() !== entryPoint.toLowerCase() ||
      requestedChain !== BigInt(chainId)
    )
      return errorResponse(
        body.id,
        400,
        -32602,
        "Sponsorship request does not match Sepolia profile",
      );
    if (body.params.length !== 4)
      return errorResponse(body.id, 400, -32602, "Sponsorship policy context is required");
    const context = body.params[3];
    if (
      !context ||
      typeof context !== "object" ||
      Array.isArray(context) ||
      (context.sponsorshipPolicyId !== undefined &&
        context.sponsorshipPolicyId !== config.sponsorshipPolicyId)
    )
      return errorResponse(
        body.id,
        400,
        -32602,
        "Sponsorship policy does not match the pinned profile",
      );
    body.params[3] = { sponsorshipPolicyId: config.sponsorshipPolicyId };
  }

  try {
    const isBundler = bundlerMethods.has(body.method);
    const upstreamResponse = await fetch(isBundler ? config.bundlerEndpoint : config.rpcEndpoint, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
      cache: "no-store",
      redirect: "error",
    });
    return new Response(upstreamResponse.body, {
      status: upstreamResponse.status,
      headers: {
        "content-type": upstreamResponse.headers.get("content-type") ?? "application/json",
        "cache-control": "no-store",
      },
    });
  } catch {
    return errorResponse(body.id, 502, -32000, "Configured Sepolia provider is unavailable");
  }
}
