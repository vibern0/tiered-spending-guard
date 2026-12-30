import { readFile } from "node:fs/promises";
import { test, expect } from "@playwright/test";
import {
  createPublicClient,
  erc20Abi,
  getAddress,
  http,
  parseAbi,
  parseUnits,
  toFunctionSelector,
  zeroAddress,
} from "viem";

// Record the browser request as well as Chromium's successful credential assertion.
// Two successful signatures alone would miss an extra prompt that failed or was retried.
async function virtualPasskeys(page) {
  await page.addInitScript(() => {
    const get = CredentialsContainer.prototype.get;
    window.passkeyRequests = [];
    const base64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
    CredentialsContainer.prototype.get = function (options) {
      if (options?.publicKey) {
        window.passkeyRequests.push({
          ids: options.publicKey.allowCredentials.map((entry) => base64(entry.id)),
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

test.beforeEach(async ({ context }) => {
  await context.route("**/api/sepolia/**", (route) => route.abort());
});

test("local wallet routes share startup and ignore the network query", async ({ page }) => {
  const manifests = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path === "/local.json" || path === "/api/sepolia/config") manifests.push(path);
  });
  await page.goto("/?network=sepolia");
  await expect.poll(() => manifests[0]).toBe("/local.json");
  await expect(page.getByRole("button", { name: "Create wallet" })).toBeEnabled();
  await expect(page.getByRole("combobox", { name: "Network" })).toHaveCount(0);
  const startup = [...manifests];
  expect(new Set(startup)).toEqual(new Set(["/local.json"]));

  for (const [name, path, heading] of [
    ["Send", "/send", "Send USDC"],
    ["Settings", "/settings", "Settings"],
    ["Wallet", "/", "Get started"],
  ]) {
    const link = page.getByRole("link", { name, exact: true });
    await expect(link).toHaveAttribute("href", path);
    await link.click();
    await expect(page).toHaveURL(new URL(path, page.url()).href);
    await expect(link).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
  }
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
  await page.goForward();
  await expect(page.getByRole("button", { name: "Create wallet" })).toBeEnabled();
  expect(manifests).toEqual(startup);
});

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
  expect(await chain.readContract({ ...tokenMetadata, functionName: "decimals" })).toBe(6);
  expect(await chain.readContract({ ...tokenMetadata, functionName: "symbol" })).toBe("USDC");
  const keys = await virtualPasskeys(page);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const link = (name) => page.getByRole("link", { name, exact: true });
  const amount = page.getByLabel("Amount (USDC)");
  const queue = page.getByRole("region", { name: "Withdrawal queue" });
  const entry = (n) => queue.getByRole("article").filter({ hasText: `#${n} · 20 USDC` });
  const tokenBalance = (owner) =>
    chain.readContract({
      address: config.token,
      abi: erc20Abi,
      functionName: "balanceOf",
      args: [owner],
    });
  const recipient = getAddress(config.recipient);
  const secondRecipient = "0x2222222222222222222222222222222222222222";
  const startingRecipientBalance = await tokenBalance(recipient);
  let safe;
  const balance = async (inSafe, received) => {
    expect(await tokenBalance(safe)).toBe(parseUnits(inSafe, 6));
    expect(await tokenBalance(recipient)).toBe(startingRecipientBalance + parseUnits(received, 6));
  };
  const guardSlots = () =>
    Promise.all(
      [
        "0x4a204f620c8c5ccdca3fd54d003badd85ba500436a431f0cbda4f558c93c34c8",
        "0xb104e0b93118902c651344349b610029d694cfdec91c589c91ebafbcd0289947",
      ].map(async (slot) =>
        getAddress("0x" + (await chain.getStorageAt({ address: safe, slot })).slice(-40)),
      ),
    );

  await test.step("Create an empty passkey Safe", async () => {
    await page.goto("/");
    await button("Create wallet").click();
    await expect(page.getByText(/Wallet ready · tiered spending is off/)).toBeVisible();
    safe = getAddress(await page.locator("p.address").innerText());
    expect(await chain.getCode({ address: safe })).toMatch(/^0x[0-9a-f]+$/i);
    expect(await guardSlots()).toEqual([zeroAddress, zeroAddress]);
    expect(keys.enrolled).toHaveLength(1);
    await balance("0", "0");
  });
  await test.step("Enroll the secondary and enable the same guard in both Safe slots", async () => {
    await link("Settings").click();
    await page.getByLabel("Approved USDC recipient").fill(recipient);
    await button("Add recipient").click();
    const extra = page.getByLabel("Approved USDC recipient 2");
    await extra.fill(recipient);
    await expect(button("Enable protected USDC transfers")).toBeDisabled();
    await extra.fill(secondRecipient);
    // Interrupt setup after the proxy batch. Neither guard can be active yet.
    let estimates = 0;
    let staleProxyRead = false;
    let missingBlock = false;
    const interrupt = async (route) => {
      const body = route.request().postDataJSON();
      if (
        !missingBlock &&
        estimates === 1 &&
        body?.method === "eth_getLogs" &&
        body.params[0].blockHash
      ) {
        missingBlock = true;
        return route.fulfill({
          json: {
            jsonrpc: "2.0",
            id: body.id,
            error: { code: -32000, message: "block not found: hash" },
          },
        });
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
        return route.fulfill({
          json: {
            jsonrpc: "2.0",
            id: body.id,
            error: { code: -32500, message: "Interrupted setup estimate" },
          },
        });
      }
      return route.continue();
    };
    await page.route(config.rpcUrl + "/", interrupt);
    await button("Enable protected USDC transfers").click();
    await expect(
      page.getByText(/Protection is still off.*Interrupted setup estimate/),
    ).toBeVisible();
    expect(missingBlock).toBe(true);
    expect(staleProxyRead).toBe(true);
    await page.unroute(config.rpcUrl + "/", interrupt);
    expect(await guardSlots()).toEqual([zeroAddress, zeroAddress]);
    await page.reload();
    await expect(link("Settings")).toHaveAttribute("aria-current", "page");
    await expect(button("Download unsigned deployments")).toHaveCount(0);
    await button("Continue enabling tiered spending").click();
    await expect(page.getByText(/Enabled · verified onchain/)).toBeVisible();
    const [transactionGuard, moduleGuard] = await guardSlots();
    expect(transactionGuard).not.toBe(zeroAddress);
    expect(moduleGuard).toBe(transactionGuard);
    const creations = await chain.getContractEvents({
      address: config.moduleFactory,
      abi: parseAbi([
        "event ModuleProxyCreation(address indexed proxy, address indexed masterCopy)",
      ]),
      eventName: "ModuleProxyCreation",
      fromBlock: 0n,
    });
    expect(creations).toHaveLength(3);
    expect(new Set(creations.map((log) => log.transactionHash)).size).toBe(1);
    for (const [index, name] of ["router", "delay", "guard"].entries()) {
      const { proxy, masterCopy } = creations[index].args;
      expect(masterCopy).toBe(getAddress(config[name + "Implementation"]));
      expect(await chain.getCode({ address: proxy })).toBe(
        "0x363d3d373d3d3d363d73" +
          masterCopy.slice(2).toLowerCase() +
          "5af43d82803e903d91602b57fd5bf3",
      );
      if (name === "guard") expect(proxy).toBe(transactionGuard);
    }
    await balance("100", "0");
    expect(await chain.getBalance({ address: safe })).toBe(0n);
    expect(keys.enrolled).toHaveLength(2);
    expect(keys.enrolled[0]).not.toBe(keys.enrolled[1]);
    await link("Wallet").click();
    await expect(page.getByText(safe, { exact: true })).toBeVisible();
  });
  await test.step("Poll spending on Send and stop when leaving the route", async () => {
    const selector = toFunctionSelector("spendState(address)").slice(2);
    let spendingReads = 0;
    const countSpending = (request) => {
      if (request.url() !== config.rpcUrl + "/" || request.method() !== "POST") return;
      const body = request.postDataJSON();
      if (body?.method === "eth_call" && body.params[0].data.includes(selector)) spendingReads++;
    };
    page.on("request", countSpending);
    try {
      await link("Send").click();
      await expect(queue).toBeVisible();
      await expect.poll(() => spendingReads).toBeGreaterThan(0);
      const beforeMine = spendingReads;
      await chain.request({ method: "evm_mine", params: [] });
      await expect.poll(() => spendingReads).toBeGreaterThan(beforeMine);
      await link("Settings").click();
      await expect(queue).toHaveCount(0);
      const afterLeave = spendingReads;
      await chain.request({ method: "evm_mine", params: [] });
      // Local polls run every 1.5 seconds, even when only the chain block changed.
      await new Promise((resolve) => setTimeout(resolve, 2200));
      expect(spendingReads).toBe(afterLeave);
      await link("Send").click();
      await expect(queue).toBeVisible();
      await expect.poll(() => spendingReads).toBeGreaterThan(afterLeave);
    } finally {
      page.off("request", countSpending);
    }
  });
  await amount.fill("0.0000001");
  await expect(button("Send USDC")).toBeDisabled();
  await amount.fill("0.000001");
  await expect(button("Send USDC")).toBeEnabled();
  const destination = page.getByLabel("Recipient", { exact: true });
  await amount.fill("31");
  await expect(button("Queue USDC")).toBeDisabled();
  await expect(page.getByText(/24 hours of approval/)).toBeVisible();
  await chain.request({ method: "evm_increaseTime", params: [86400] });
  await chain.request({ method: "evm_mine", params: [] });
  await expect(button("Queue USDC")).toBeEnabled();
  const unlisted = "0x1111111111111111111111111111111111111111";
  const initial = await tokenBalance(unlisted);
  await destination.fill(unlisted);
  await expect(button("Queue USDC")).toBeDisabled();
  const [primary, secondary] = keys.enrolled;
  await test.step("Reject a mismatched EntryPoint hash before broadcast", async () => {
    const selector = toFunctionSelector(
      "getUserOpHash((address,uint256,bytes,bytes,bytes32,uint256,bytes32,bytes,bytes))",
    );
    let submissions = 0;
    const mismatch = async (route) => {
      const body = route.request().postDataJSON();
      if (body?.method === "eth_sendUserOperation") submissions++;
      if (body?.method === "eth_call" && body.params[0].data.startsWith(selector))
        return route.fulfill({
          json: { jsonrpc: "2.0", id: body.id, result: "0x" + "00".repeat(32) },
        });
      return route.continue();
    };
    await page.route(config.rpcUrl + "/", mismatch);
    await amount.fill("1");
    await keys.confirm([primary], async () => {
      await button("Send USDC").click();
      await expect(page.getByText("EntryPoint operation hash mismatch.")).toBeVisible();
    });
    await page.unroute(config.rpcUrl + "/", mismatch);
    await expect(button("Send USDC")).toBeEnabled();
    await expect(destination).toHaveValue(unlisted);
    await expect(amount).toHaveValue("1");
    expect(submissions).toBe(0);
    expect(await tokenBalance(unlisted)).toBe(initial);
  });
  await test.step("Preserve a submitted transfer across navigation, tabs and reload", async () => {
    const storageKey = "static-vault.local.v2:" + config.rpcUrl;
    const pending = () =>
      page.evaluate((key) => JSON.parse(localStorage.getItem(key))?.pending?.hash, storageKey);
    let withheld = 0;
    let submissions = 0;
    const holdReceipt = async (route) => {
      const body = route.request().postDataJSON();
      if (body?.method === "eth_sendUserOperation") submissions++;
      if (body?.method !== "eth_getUserOperationReceipt") return route.continue();
      const response = await route.fetch();
      const receipt = await response.json();
      if (receipt.result) withheld++;
      return route.fulfill({ json: { ...receipt, result: null } });
    };
    await page.route(config.rpcUrl + "/", holdReceipt);
    const other = await page.context().newPage();
    try {
      await other.goto("/");
      await expect(other.getByText("Tiered spending enabled")).toBeVisible();
      await page.bringToFront();
      await amount.fill("1");
      await destination.fill(unlisted);
      await keys.confirm([primary], async () => {
        await button("Send USDC").click();
        await expect.poll(() => withheld).toBeGreaterThan(0);
      });
      const hash = await pending();
      expect(hash).toMatch(/^0x[0-9a-f]{64}$/i);
      await link("Settings").click();
      await expect(page.getByText(hash, { exact: true })).toBeVisible();
      expect(await pending()).toBe(hash);
      const acquired = await other.evaluate(() =>
        navigator.locks.request("static-vault.local.v2", { ifAvailable: true }, Boolean),
      );
      expect(acquired).toBe(false);
      await link("Send").click();
      await expect(button("Send USDC")).toBeDisabled();
      await page.reload();
      await expect(page.getByText(/Submission is still unresolved/)).toBeVisible();
      await expect(page.getByText(hash, { exact: true })).toBeVisible();
      await expect(button("Log out")).toBeDisabled();
      expect(await pending()).toBe(hash);
      expect(submissions).toBe(1);
    } finally {
      await other.close();
      await page.unroute(config.rpcUrl + "/", holdReceipt);
    }
    await link("Wallet").click();
    await button("Refresh onchain status").click();
    await expect.poll(pending).toBeUndefined();
    await link("Send").click();
    await expect(page.getByText("1 / 10 USDC", { exact: true })).toBeVisible();
    await expect(page.getByText("1 / 30 USDC", { exact: true })).toBeVisible();
  });
  await test.step("Send 9.1 USDC with both passkeys", async () => {
    await destination.fill(unlisted);
    await amount.fill("9.1");
    await keys.confirm([primary, secondary], async () => {
      await button("Send USDC").click();
      await expect(page.getByText("Sent 9.1 USDC to", { exact: false })).toBeVisible();
    });
    await expect(page.getByText("10 / 10 USDC", { exact: true })).toBeVisible();
    await expect(page.getByText("10.1 / 30 USDC", { exact: true })).toBeVisible();
  });
  expect(await tokenBalance(unlisted)).toBe(initial + parseUnits("10.1", 6));
  await amount.fill("20");
  await expect(button("Queue USDC")).toBeDisabled();
  for (const n of [0, 1]) {
    await test.step(`Queue the full 20 USDC as withdrawal #${n} with both passkeys`, async () => {
      await destination.fill(n === 0 ? secondRecipient : recipient);
      await amount.fill("20");
      await keys.confirm([primary, secondary], async () => {
        await button("Queue USDC").click();
        await expect(entry(n)).toContainText(n === 0 ? secondRecipient : recipient);
      });
      await balance("89.9", "0");
    });
  }
  await test.step("Reload and cancel only the oldest withdrawal with both passkeys", async () => {
    await page.reload();
    await expect(entry(0).getByRole("button", { name: "Execute withdrawal" })).toBeDisabled();
    await keys.confirm([primary, secondary], async () => {
      await entry(0).getByRole("button", { name: "Cancel withdrawal" }).click();
      await expect(page.getByText("Withdrawal #0 cancelled.", { exact: true })).toBeVisible();
    });
    await expect(entry(0)).toHaveCount(0);
    await expect(entry(1)).toBeVisible();
    await balance("89.9", "0");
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
      await expect(page.getByText("Withdrawal #1 executed.", { exact: true })).toBeVisible();
    });
    await expect(queue.getByText("No pending withdrawals.")).toBeVisible();
    await expect(page.getByText("10.1 / 30 USDC", { exact: true })).toBeVisible();
    await expect(
      page.getByText("Delayed withdrawals executed").locator("..").locator("dd"),
    ).toHaveText("20 USDC");
    await balance("69.9", "20");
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
    const queuedAt = (await chain.getBlock({ blockNumber: operations.at(-3).blockNumber }))
      .timestamp;
    const executedAt = (await chain.getBlock({ blockNumber: operations.at(-1).blockNumber }))
      .timestamp;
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
  await test.step("Log out, reject a forged file and reconnect with the primary passkey", async () => {
    await link("Wallet").click();
    await page.evaluate(() => {
      sessionStorage.setItem("temporary", "test");
      localStorage.setItem("other", "test");
      document.cookie = "temporary=test; path=/";
    });
    const other = await page.context().newPage();
    await other.goto("/send");
    await expect(other.getByLabel("Amount (USDC)")).toBeVisible();
    await button("Log out").click();
    const download = page.waitForEvent("download");
    await button("Download reconnect file").click();
    const buffer = await readFile(await (await download).path());
    const backup = JSON.parse(buffer.toString());
    expect(backup.wallets[0].safe).toBe(safe);
    await button("Clear site data and log out").click();
    await expect(other.getByLabel("Amount (USDC)")).toHaveCount(0);
    await other.getByRole("link", { name: "Wallet", exact: true }).click();
    await expect(other.getByRole("button", { name: "Connect existing wallet" })).toBeEnabled();
    await other.close();
    await expect(button("Connect existing wallet")).toBeEnabled();
    await expect(button("Create wallet")).toBeEnabled();
    expect(
      await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie]),
    ).toEqual([0, 0, ""]);
    await button("Connect existing wallet").click();
    const file = page.getByLabel("Reconnect file");
    backup.wallets[0].salt = "0x" + "00".repeat(32);
    await file.setInputFiles({
      name: "wrong.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(backup)),
    });
    await button("Connect with passkey").click();
    await expect(
      page.getByText("Saved Safe address does not match its initialization."),
    ).toBeVisible();
    expect(await page.evaluate(() => localStorage.length)).toBe(0);
    await file.setInputFiles({ name: "wallet.json", mimeType: "application/json", buffer });
    await page.evaluate(() => {
      const original = CredentialsContainer.prototype.get;
      CredentialsContainer.prototype.get = async function (options) {
        CredentialsContainer.prototype.get = original;
        const credential = await original.call(this, options);
        const signature = new Uint8Array(credential.response.signature);
        signature[signature.length - 1] ^= 1;
        Object.defineProperty(credential.response, "signature", { value: signature.buffer });
        return credential;
      };
    });
    await button("Connect with passkey").click();
    await expect(page.getByText("The passkey does not match this wallet.")).toBeVisible();
    expect(await page.evaluate(() => localStorage.length)).toBe(0);
    await keys.confirm([primary], async () => {
      await button("Connect with passkey").click();
      await expect(page.getByText("Tiered spending enabled")).toBeVisible();
    });
    await expect(page.getByText(safe, { exact: true })).toBeVisible();
    await link("Send").click();
    await expect(button("Send USDC")).toBeEnabled();
    expect(keys.enrolled).toHaveLength(2);
  });
});

test("reports missing guard code separately and blocks enrollment", async ({ page }) => {
  await page.route("**/local.json", async (route) => {
    const manifest = await (await route.fetch()).json();
    manifest.guardImplementation = zeroAddress;
    await route.fulfill({ json: manifest });
  });
  await page.goto("/");
  await expect(
    page.getByText(`Local RPC returned no guard code at ${zeroAddress}.`, { exact: false }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Create wallet" })).toBeDisabled();
});

test("a token runtime mismatch cannot open the USDC wallet", async ({ page }) => {
  await page.route("**/local.json", async (route) => {
    const response = await route.fetch();
    const manifest = await response.json();
    // Runtime hash of the previous 18-decimal ERC20Mock fixture.
    manifest.hashes.token = "0x14ae8b3e55ca9783819bbe758406f5bbd5ab40656066110c299e8de1cb0e8ed6";
    await route.fulfill({ json: manifest });
  });
  await page.goto("/");
  await expect(page.getByText(/Local token runtime does not match the manifest/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Create wallet" })).toBeDisabled();
});

for (const name of [
  "moduleFactory",
  "routerImplementation",
  "guardImplementation",
  "delayImplementation",
]) {
  test(`rejects a mismatched ${name} before enrollment`, async ({ page }) => {
    await page.route("**/local.json", async (route) => {
      const manifest = await (await route.fetch()).json();
      manifest[name] = manifest.singleton;
      await route.fulfill({ json: manifest });
    });
    await page.goto("/");
    await expect(
      page.getByText(`Local ${name} runtime does not match the manifest.`),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Create wallet" })).toBeDisabled();
  });
}
