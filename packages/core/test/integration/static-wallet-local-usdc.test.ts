import { expect } from "chai";
import hre from "hardhat";

describe("static wallet local USDC behavior", () => {
  it("uses six decimals and applies Circle-style pause and blacklist transfer rules", async () => {
    const [owner, holder, recipient, blocked] =
      await hre.viem.getWalletClients();
    const token = await hre.viem.deployContract("LocalUsdc", [
      holder.account.address,
      2_000_000n,
    ]);
    const publicClient = await hre.viem.getPublicClient();

    expect(await token.read.decimals()).to.equal(6);
    expect(await token.read.name()).to.equal("Local test USDC");
    expect(await token.read.symbol()).to.equal("USDC");

    await token.write.transfer([recipient.account.address, 1_000_000n], {
      account: holder.account,
    });
    expect(await token.read.balanceOf([recipient.account.address])).to.equal(
      1_000_000n,
    );

    await token.write.pause({ account: owner.account });
    await expect(
      token.write.transfer([recipient.account.address, 1n], {
        account: holder.account,
      }),
    ).to.be.rejectedWith("Pausable: paused");
    await token.write.unpause({ account: owner.account });

    await token.write.blacklist([blocked.account.address], {
      account: owner.account,
    });
    await expect(
      token.write.transfer([blocked.account.address, 1n], {
        account: holder.account,
      }),
    ).to.be.rejectedWith("Blacklistable: account is blacklisted");
    await token.write.unblacklist([blocked.account.address], {
      account: owner.account,
    });
    await token.write.transfer([blocked.account.address, 1n], {
      account: holder.account,
    });
    expect(await token.read.balanceOf([blocked.account.address])).to.equal(1n);
    expect(await publicClient.getChainId()).to.equal(31337);
  });
});
