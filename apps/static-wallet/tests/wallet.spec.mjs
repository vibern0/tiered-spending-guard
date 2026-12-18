import { test, expect } from "@playwright/test";
import {
  createPublicClient,
  erc20Abi,
  getAddress,
  http,
  parseAbi,
  parseUnits,
  zeroAddress,
} from "viem";

// Record the browser request as well as Chromium's successful credential assertion.
// Two successful signatures alone would miss an extra prompt that failed or was retried.
async function virtualPasskeys(page) {
  await page.addInitScript(() => {
    const get = CredentialsContainer.prototype.get;
    window.passkeyRequests = [];
    const base64 = (bytes) =>
      btoa(String.fromCharCode(...new Uint8Array(bytes)));
    CredentialsContainer.prototype.get = function (options) {
      if (options?.publicKey) {
        window.passkeyRequests.push({
          ids: options.publicKey.allowCredentials.map((entry) =>
            base64(entry.id),
          ),
          challenge: base64(options.publicKey.challenge),
        });
      }
      return get.call(this, options);
    };
  });
  const session = await page.context().newCDPSession(page);
  const enrolled = [];
  const asserted = [];
  session.on("WebAuthn.credentialAdded", ({ credential }) =>
    enrolled.push(credential.credentialId),
  );
  session.on("WebAuthn.credentialAsserted", ({ credential }) =>
    asserted.push(credential.credentialId),
  );
  await session.send("WebAuthn.enable");
  await session.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  return {
    enrolled,
    async confirm(ids, action) {
      asserted.length = 0;
      await page.evaluate(() => {
        window.passkeyRequests.length = 0;
      });
      await action();
      const requests = await page.evaluate(() => window.passkeyRequests);
      expect(requests.map((r) => r.ids)).toEqual(ids.map((id) => [id]));
      expect(new Set(requests.map((r) => r.challenge)).size).toBe(1);
      expect(asserted).toEqual(ids);
    },
  };
}

test("create a Safe, enable protection, spend, queue, cancel and execute with sponsored gas", async ({
  page,
  request,
}) => {
  const response = await request.get("/local.json");
  expect(response.ok()).toBe(true);
  const config = await response.json();
  expect(config.rpcUrl).toBe("http://127.0.0.1:18547");
  expect(config.bundlerUrl).toBe(config.rpcUrl);
  const chain = createPublicClient({ transport: http(config.rpcUrl) });
  expect(await chain.getChainId()).toBe(31337);
  const tokenMetadata = { address: config.token, abi: erc20Abi };
  expect(
    await chain.readContract({ ...tokenMetadata, functionName: "decimals" }),
  ).toBe(6);
  expect(
    await chain.readContract({ ...tokenMetadata, functionName: "symbol" }),
  ).toBe("USDC");
  const keys = await virtualPasskeys(page);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const amount = page.getByLabel("Amount (USDC)");
  const queue = page.getByRole("region", { name: "Withdrawal queue" });
  const entry = (n) =>
    queue.getByRole("article").filter({ hasText: `#${n} · 20 USDC` });
  const tokenBalance = (owner) =>
    chain.readContract({
      address: config.token,
      abi: erc20Abi,
      functionName: "balanceOf",
      args: [owner],
    });
  const recipient = getAddress(config.recipient);
  const startingRecipientBalance = await tokenBalance(recipient);
  let safe;
  const balance = async (inSafe, received) => {
    expect(await tokenBalance(safe)).toBe(parseUnits(inSafe, 6));
    expect(await tokenBalance(recipient)).toBe(
      startingRecipientBalance + parseUnits(received, 6),
    );
  };
  const guardSlots = () =>
    Promise.all(
      [
        "0x4a204f620c8c5ccdca3fd54d003badd85ba500436a431f0cbda4f558c93c34c8",
        "0xb104e0b93118902c651344349b610029d694cfdec91c589c91ebafbcd0289947",
      ].map(async (slot) =>
        getAddress(
          "0x" + (await chain.getStorageAt({ address: safe, slot })).slice(-40),
        ),
      ),
    );

  await test.step("Create an empty passkey Safe", async () => {
    await page.goto("/");
    await button("Create wallet").click();
    await expect(
      page.getByText(/Wallet ready · tiered spending is off/),
    ).toBeVisible();
    safe = getAddress(await page.locator("p.address").innerText());
    expect(await chain.getCode({ address: safe })).toMatch(/^0x[0-9a-f]+$/i);
    expect(await guardSlots()).toEqual([zeroAddress, zeroAddress]);
    expect(keys.enrolled).toHaveLength(1);
    await balance("0", "0");
  });
  await test.step("Enroll the secondary and enable the same guard in both Safe slots", async () => {
    await button("Settings").click();
    await page.getByLabel("Approved USDC recipient").fill(recipient);
    // Interrupt setup after the proxy batch. Neither guard can be active yet.
    let estimates = 0;
    let staleProxyRead = false;
    let missingBlock = false;
    const interrupt = async (route) => {
      const body = route.request().postDataJSON();
      if (!missingBlock && estimates === 1 && body?.method === "eth_getLogs" && body.params[0].blockHash) {
        missingBlock = true;
        return route.fulfill({ json: {
          jsonrpc: "2.0", id: body.id,
          error: { code: -32000, message: "block not found: hash" },
        } });
      }
      if (!staleProxyRead && estimates === 1 && body?.method === "eth_getCode") {
        const response = await route.fetch();
        const json = await response.json();
        if (json.result?.startsWith("0x363d3d373d3d3d363d73")) {
          // Simulate a lagging RPC replica immediately after the receipt.
          staleProxyRead = true;
          return route.fulfill({ json: { ...json, result: "0x" } });
        }
        return route.fulfill({ response });
      }
      if (body?.method === "eth_estimateUserOperationGas" && ++estimates === 2) {
        return route.fulfill({ json: {
          jsonrpc: "2.0", id: body.id,
          error: { code: -32500, message: "Interrupted setup estimate" },
        } });
      }
      return route.continue();
    };
    await page.route(config.rpcUrl + "/", interrupt);
    await button("Enable protected USDC transfers").click();
    await expect(page.getByText(/Protection is still off.*Interrupted setup estimate/)).toBeVisible();
    expect(missingBlock).toBe(true);
    expect(staleProxyRead).toBe(true);
    await page.unroute(config.rpcUrl + "/", interrupt);
    expect(await guardSlots()).toEqual([zeroAddress, zeroAddress]);
    await page.reload();
    await button("Settings").click();
    await expect(button("Download unsigned deployments")).toHaveCount(0);
    await button("Continue enabling tiered spending").click();
    await expect(page.getByText(/Enabled · verified onchain/)).toBeVisible();
    const [transactionGuard, moduleGuard] = await guardSlots();
    expect(transactionGuard).not.toBe(zeroAddress);
    expect(moduleGuard).toBe(transactionGuard);
    const creations = await chain.getContractEvents({
      address: config.moduleFactory,
      abi: parseAbi(["event ModuleProxyCreation(address indexed proxy, address indexed masterCopy)"]),
      eventName: "ModuleProxyCreation",
      fromBlock: 0n,
    });
    expect(creations).toHaveLength(3);
    expect(new Set(creations.map(log => log.transactionHash)).size).toBe(1);
    for (const [index, name] of ["router", "delay", "guard"].entries()) {
      const { proxy, masterCopy } = creations[index].args;
      expect(masterCopy).toBe(getAddress(config[name + "Implementation"]));
      expect(await chain.getCode({ address: proxy })).toBe(
        "0x363d3d373d3d3d363d73" + masterCopy.slice(2).toLowerCase() + "5af43d82803e903d91602b57fd5bf3",
      );
      if (name === "guard") expect(proxy).toBe(transactionGuard);
    }
    await balance("100", "0");
    expect(await chain.getBalance({ address: safe })).toBe(0n);
    expect(keys.enrolled).toHaveLength(2);
    expect(keys.enrolled[0]).not.toBe(keys.enrolled[1]);
    await button("← Wallet").click();
    await expect(page.getByText(safe, { exact: true })).toBeVisible();
  });
  await amount.fill("0.0000001");
  await expect(button("Send USDC")).toBeDisabled();
  await amount.fill("0.000001");
  await expect(button("Send USDC")).toBeEnabled();
  const [primary, secondary] = keys.enrolled;
  for (const [value, ids, baseUsed, totalUsed] of [
    ["1", [primary], "1", "1"],
    ["9.1", [primary, secondary], "10", "10.1"],
  ]) {
    await test.step(`Send ${value} USDC with ${ids.length} passkey approval(s)`, async () => {
      await amount.fill(value);
      await keys.confirm(ids, async () => {
        await button("Send USDC").click();
        await expect(
          page.getByText(`Sent ${value} USDC to`, { exact: false }),
        ).toBeVisible();
      });
      await expect(
        page.getByText(`${baseUsed} / 10 USDC`, { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText(`${totalUsed} / 30 USDC`, { exact: true }),
      ).toBeVisible();
    });
  }
  for (const n of [0, 1]) {
    await test.step(`Queue the full 20 USDC as withdrawal #${n} with both passkeys`, async () => {
      await amount.fill("20");
      await keys.confirm([primary, secondary], async () => {
        await button("Queue USDC").click();
        await expect(entry(n)).toBeVisible();
      });
      await balance("89.9", "10.1");
    });
  }
  await test.step("Reload and cancel only the oldest withdrawal with both passkeys", async () => {
    await page.reload();
    await expect(
      entry(0).getByRole("button", { name: "Execute withdrawal" }),
    ).toBeDisabled();
    await keys.confirm([primary, secondary], async () => {
      await entry(0).getByRole("button", { name: "Cancel withdrawal" }).click();
      await expect(
        page.getByText("Withdrawal #0 cancelled.", { exact: true }),
      ).toBeVisible();
    });
    await expect(entry(0)).toHaveCount(0);
    await expect(entry(1)).toBeVisible();
    await balance("89.9", "10.1");
  });
  await test.step("Execute the surviving withdrawal after its 120-second cooldown", async () => {
    await chain.request({ method: "evm_increaseTime", params: [121] });
    await chain.request({ method: "evm_mine", params: [] });
    const execute = entry(1).getByRole("button", {
      name: "Execute withdrawal",
    });
    await expect(execute).toBeDisabled();
    await expect(execute).toBeEnabled({ timeout: 155_000 });
    await keys.confirm([primary], async () => {
      await execute.click();
      await expect(
        page.getByText("Withdrawal #1 executed.", { exact: true }),
      ).toBeVisible();
    });
    await expect(queue.getByText("No pending withdrawals.")).toBeVisible();
    await expect(
      page.getByText("10.1 / 30 USDC", { exact: true }),
    ).toBeVisible();
    await expect(
      page
        .getByText("Delayed withdrawals executed")
        .locator("..")
        .locator("dd"),
    ).toHaveText("20 USDC");
    await balance("69.9", "30.1");
  });
  await test.step("Verify cooldown and sponsorship against EntryPoint receipts", async () => {
    const operations = await chain.getContractEvents({
      address: config.entryPoint,
      abi: parseAbi([
        "event UserOperationEvent(bytes32 indexed userOpHash,address indexed sender,address indexed paymaster,uint256 nonce,bool success,uint256 actualGasCost,uint256 actualGasUsed)",
      ]),
      eventName: "UserOperationEvent",
      args: { sender: safe },
      fromBlock: 0n,
      toBlock: "latest",
    });
    // Creation, proxy batch, preparation, activation, two sends, two queues, cancellation, execution.
    expect(operations).toHaveLength(10);
    const queuedAt = (
      await chain.getBlock({ blockNumber: operations.at(-3).blockNumber })
    ).timestamp;
    const executedAt = (
      await chain.getBlock({ blockNumber: operations.at(-1).blockNumber })
    ).timestamp;
    expect(executedAt - queuedAt).toBeGreaterThanOrEqual(120n);
    expect(executedAt - queuedAt).toBeLessThanOrEqual(720n);
    const deposit = (owner, blockNumber) =>
      chain.readContract({
        address: config.entryPoint,
        abi: parseAbi(["function balanceOf(address) view returns(uint256)"]),
        functionName: "balanceOf",
        args: [owner],
        blockNumber,
      });
    for (const { args, blockNumber } of operations) {
      expect(args.success).toBe(true);
      expect(args.paymaster).toBe(getAddress(config.paymaster));
      expect(args.actualGasCost).toBeGreaterThan(0n);
      expect(
        (await deposit(config.paymaster, blockNumber - 1n)) -
          (await deposit(config.paymaster, blockNumber)),
      ).toBe(args.actualGasCost);
      expect(await deposit(safe, blockNumber)).toBe(0n);
    }
    expect(await chain.getBalance({ address: safe })).toBe(0n);
  });
});

test("a token runtime mismatch cannot open the USDC wallet", async ({ page }) => {
  await page.route("**/local.json", async (route) => {
    const response = await route.fetch();
    const manifest = await response.json();
    // Runtime hash of the previous 18-decimal ERC20Mock fixture.
    manifest.hashes.token =
      "0x14ae8b3e55ca9783819bbe758406f5bbd5ab40656066110c299e8de1cb0e8ed6";
    await route.fulfill({ json: manifest });
  });
  await page.goto("/");
  await expect(
    page.getByText(/Local token runtime does not match the manifest/),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Create wallet" }),
  ).toBeDisabled();
});

for (const name of ["moduleFactory", "routerImplementation", "guardImplementation", "delayImplementation"]) {
  test(`rejects a mismatched ${name} before enrollment`, async ({ page }) => {
    await page.route("**/local.json", async (route) => {
      const manifest = await (await route.fetch()).json();
      manifest[name] = manifest.singleton;
      await route.fulfill({ json: manifest });
    });
    await page.goto("/");
    await expect(page.getByText(`Local ${name} runtime does not match the manifest.`)).toBeVisible();
    await expect(page.getByRole("button", { name: "Create wallet" })).toBeDisabled();
  });
}
