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
    res.end(JSON.stringify({ jsonrpc: "2.0", id: body.id, result: "forwarded" }));
  }).listen(port, "127.0.0.1");
}

before(async () => {
  rpcServer = mock("rpc", rpcPort);
  bundlerServer = mock("bundler", bundlerPort);
  nextServer = spawn(process.execPath, [nextBin, "dev", "--hostname", "127.0.0.1", "--port", String(nextPort)], {
    cwd: walletRoot,
    env: {
      ...process.env,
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
