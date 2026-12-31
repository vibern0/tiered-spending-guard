const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { createServer } = require("node:http");
const path = require("node:path");
const { after, before, test } = require("node:test");

const repo = path.resolve(__dirname, "../../../..");
const walletRoot = path.join(repo, "apps/static-wallet");
const nextBin = require.resolve("next/dist/bin/next", { paths: [walletRoot] });
const nextPort = 19581;
const rpcPort = 19582;
const bundlerPort = 19583;
const entryPoint = "0x0000000071727De22E5E9d8BAf0edAc6f37da032";
const paymaster = "0x0000000000000000000000000000000000000001";
const recipient = "0x0000000000000000000000000000000000000002";
const runtimeHash = `0x${"11".repeat(32)}`;
const policyId = "sp_test_wallet_policy";
const providerKey = "private-test-value";
const forwarded = [];
let rpcServer;
let bundlerServer;
let nextServer;

function mock(label, port) {
  return createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    forwarded.push({ label, body });
    res.writeHead(200, { "content-type": "application/json" });
    const reply = ({ id }) => id === 99
      ? { code: -32005, message: "Too Many Requests" }
      : { jsonrpc: "2.0", id: id === 98 ? 1 : id, result: "forwarded" };
    res.end(JSON.stringify(Array.isArray(body) ? body.map(reply).reverse() : reply(body)));
  }).listen(port, "127.0.0.1");
}

before(async () => {
  rpcServer = mock("rpc", rpcPort);
  bundlerServer = mock("bundler", bundlerPort);
  nextServer = spawn(process.execPath, [nextBin, "dev", "--hostname", "127.0.0.1", "--port", String(nextPort)], {
    cwd: walletRoot,
    env: {
      ...process.env,
      STATIC_WALLET_TEST_BUILD: "1",
      STATIC_WALLET_LOCAL_DEPLOYMENT: "",
      STATIC_WALLET_SEPOLIA_RPC_URL: `http://127.0.0.1:${rpcPort}/rpc?token=${providerKey}`,
      STATIC_WALLET_SEPOLIA_BUNDLER_URL: `http://127.0.0.1:${bundlerPort}/rpc?token=${providerKey}`,
      STATIC_WALLET_SEPOLIA_SPONSORSHIP_POLICY_ID: policyId,
      STATIC_WALLET_SEPOLIA_PAYMASTER_ADDRESS: paymaster,
      STATIC_WALLET_SEPOLIA_PAYMASTER_RUNTIME_HASH: runtimeHash,
      STATIC_WALLET_SEPOLIA_RECIPIENT: recipient,
    },
    stdio: "ignore",
  });
  const url = `http://127.0.0.1:${nextPort}/api/sepolia/config`;
  for (let tries = 0; tries < 240; tries++) {
    if (nextServer.exitCode !== null) throw Error(`Next.js exited with code ${nextServer.exitCode}`);
    try {
      const response = await fetch(url);
      if (response.status === 200) return;
    } catch { /* wait for Next.js to compile and bind */ }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw Error("Next.js Sepolia routes did not start");
});

after(() => {
  nextServer?.kill("SIGTERM");
  rpcServer?.close();
  bundlerServer?.close();
});

test("keeps provider credentials server-side and pins the sponsorship policy", async () => {
  const base = `http://127.0.0.1:${nextPort}`;
  const configResponse = await fetch(base + "/api/sepolia/config");
  const config = await configResponse.json();
  assert.equal(config.chainId, 11155111);
  assert.equal(config.entryPoint, entryPoint);
  assert.equal(config.paymaster, paymaster);
  assert.equal(config.sponsorshipPolicyId, policyId);
  assert.equal(config.rpcUrl, "/api/sepolia/rpc");
  assert.equal(JSON.stringify(config).includes(providerKey), false);
  const appOrigin = new URL(configResponse.url).origin;

  const request = (method, params = [], origin = appOrigin) => fetch(appOrigin + "/api/sepolia/rpc", {
    method: "POST",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const blocked = await request("eth_sendRawTransaction", ["0x1234"]);
  assert.equal(blocked.status, 403);
  const wrongOrigin = await request("eth_chainId", [], "https://attacker.example");
  assert.equal(wrongOrigin.status, 403);
  const wrongEp = await request("eth_sendUserOperation", [{}, recipient]);
  assert.equal(wrongEp.status, 400, JSON.stringify(await wrongEp.json()));

  const paymasterReply = await request("pm_getPaymasterStubData", [{}, entryPoint, "0xaa36a7", {}]);
  assert.equal((await paymasterReply.json()).result, "forwarded");
  assert.equal(forwarded.at(-1).label, "bundler");
  assert.equal(forwarded.at(-1).body.params[3].sponsorshipPolicyId, policyId);

  const paymasterData = await request("pm_getPaymasterData", [{}, entryPoint, "0xaa36a7", { sponsorshipPolicyId: policyId }]);
  assert.equal((await paymasterData.json()).result, "forwarded");
  assert.equal(forwarded.at(-1).body.params[3].sponsorshipPolicyId, policyId);

  const wrongPolicy = await request("pm_getPaymasterData", [{}, entryPoint, "0xaa36a7", { sponsorshipPolicyId: "sp_other" }]);
  assert.equal(wrongPolicy.status, 400);
  assert.equal(forwarded.length, 2);
});

test("only bounded, uniquely identified read batches reach the Sepolia RPC", async () => {
  const origin = `http://127.0.0.1:${nextPort}`;
  const send = body => fetch(origin + "/api/sepolia/rpc", {
    method: "POST", headers: { origin, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const read = { jsonrpc: "2.0", id: 1, method: "eth_chainId" };
  const count = forwarded.length;
  for (const body of [[], [read, read], [read, null],
    [read, { ...read, id: 2, method: "eth_sendUserOperation", params: [{}, entryPoint] }],
    [read, { ...read, id: 2, method: "pm_getPaymasterData", params: [] }],
    Array.from({ length: 65 }, (_, id) => ({ ...read, id })),
  ]) assert.equal((await send(body)).ok, false);
  assert.equal(forwarded.length, count);
  const response = await send([read, { ...read, id: 2, method: "eth_blockNumber" }]);
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).map(r => r.id).sort(), [1, 2]);
  assert.equal(forwarded.length, count + 1);
  assert.equal(forwarded.at(-1).label, "rpc");
  assert.equal((await send([read, { ...read, id: 98 }])).status, 502);
  const large = await send(Array.from({ length: 17 }, (_, id) => ({ ...read, id })));
  assert.equal((await large.json()).length, 17);
  assert.deepEqual(forwarded.slice(-2).map(item => item.body.length), [16, 1]);
  const limited = await send([read, { ...read, id: 99 }]);
  assert.equal(limited.status, 429);
  assert.deepEqual((await limited.json()).map(item => [item.id, item.error.code]), [[1, -32005], [99, -32005]]);
  assert.equal(forwarded.length, count + 6);
  assert.deepEqual(forwarded.at(-1).body.map(item => item.id), [99]);
});
