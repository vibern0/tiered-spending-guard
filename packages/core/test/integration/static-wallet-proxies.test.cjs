const { expect } = require("chai");
const hre = require("hardhat");
const {
  encodeFunctionData,
  getContract,
  keccak256,
  zeroAddress,
} = require("viem");

describe("Static wallet proxy bindings", function () {
  it("reproduces the published Sepolia release from the same artifacts", function () {
    const {
      manifest,
    } = require("../../scripts/static-wallet/sepolia-release.cjs");
    expect(manifest).to.deep.equal(
      require("../../../../apps/static-wallet/src/app/api/sepolia/sepolia-release.json"),
    );
  });

  it("locks implementations, isolates clones and rolls back a wrong-Safe router", async function () {
    const [wallet] = await hre.viem.getWalletClients();
    const client = await hre.viem.getPublicClient();
    const deploy = hre.viem.deployContract;
    const safe = await deploy("Safe");
    const other = await deploy("Safe");
    const module = require("@safe-global/safe-4337/build/artifacts/contracts/Safe4337Module.sol/Safe4337Module.json");
    const ep = "0x0000000071727De22E5E9d8BAf0edAc6f37da032";
    const hash = await wallet.deployContract({
      abi: module.abi,
      bytecode: module.bytecode,
      args: [ep],
    });
    const standard = (await client.waitForTransactionReceipt({ hash }))
      .contractAddress;
    const factory = await deploy("ModuleProxyFactory");
    const router = await deploy("Safe4337InstantRouter", [
      safe.address,
      standard,
      ep,
      safe.address,
      other.address,
    ]);
    const guard = await deploy("TieredSpendingGuard4337", [
      [safe.address, other.address, zeroAddress, other.address, 86400n, 0n],
      keccak256("0x"),
    ]);
    async function clone(base, args) {
      const init = encodeFunctionData({
        abi: base.abi,
        functionName: "initializeProxy",
        args,
      });
      const { result, request } = await factory.simulate.deployModule([
        base.address,
        init,
        1n,
      ]);
      await wallet.writeContract(request);
      return getContract({
        address: result,
        abi: base.abi,
        client: { public: client, wallet },
      });
    }
    await expect(router.write.initializeProxy([safe.address])).to.be.rejected;
    await expect(clone(router, [wallet.account.address])).to.be.rejected;
    const a = await clone(router, [safe.address]);
    const b = await clone(router, [other.address]);
    expect((await a.read.SAFE()).toLowerCase()).to.equal(safe.address);
    expect((await b.read.SAFE()).toLowerCase()).to.equal(other.address);
    expect(await client.getCode({ address: a.address })).to.equal(
      await client.getCode({ address: b.address }),
    );
    await expect(a.write.initializeProxy([other.address])).to.be.rejected;
    await expect(clone(router, [safe.address])).to.be.rejected;
    const args = [safe.address, other.address, other.address, a.address];
    await expect(guard.write.initializeProxy(args)).to.be.rejected;
    await expect(clone(guard, [...args.slice(0, 3), b.address])).to.be.rejected;
    const g = await clone(guard, args);
    expect(await g.read.aaRouter()).to.equal(a.address);
    expect(await g.read.expectedRouterRuntimeHash()).to.equal(
      keccak256(await client.getCode({ address: a.address })),
    );
    await expect(g.write.initializeProxy(args)).to.be.rejected;
  });
});
