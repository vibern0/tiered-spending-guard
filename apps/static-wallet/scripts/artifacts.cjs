const fs = require("node:fs");
const path = require("node:path");
const { keccak256 } = require("viem");
const core = path.resolve(__dirname, "../../../packages/core");
const dependency = (p) => require(path.join(core, "node_modules", p));
const local = (p) => require(path.join(core, "artifacts/contracts", p));
const items = {
  safe: dependency(
    "@safe-global/safe-smart-account/build/artifacts/contracts/Safe.sol/Safe.json",
  ),
  proxy: dependency(
    "@safe-global/safe-smart-account/build/artifacts/contracts/proxies/SafeProxy.sol/SafeProxy.json",
  ),
  factory: dependency(
    "@safe-global/safe-smart-account/build/artifacts/contracts/proxies/SafeProxyFactory.sol/SafeProxyFactory.json",
  ),
  module: dependency(
    "@safe-global/safe-4337/build/artifacts/contracts/Safe4337Module.sol/Safe4337Module.json",
  ),
  setup: dependency(
    "@safe-global/safe-4337/build/artifacts/contracts/SafeModuleSetup.sol/SafeModuleSetup.json",
  ),
  signerFactory: dependency(
    "@safe-global/safe-passkey/build/artifacts/contracts/SafeWebAuthnSignerFactory.sol/SafeWebAuthnSignerFactory.json",
  ),
  moduleFactory: require(path.join(core, "artifacts/@gnosis-guild/zodiac-core/contracts/factory/ModuleProxyFactory.sol/ModuleProxyFactory.json")),
  router: local("Safe4337InstantRouter.sol/Safe4337InstantRouter.json"),
  guard: local("TieredSpendingGuard4337.sol/TieredSpendingGuard4337.json"),
  delay: local("test/ZodiacDelayV1_1_1.sol/ZodiacDelayV1_1_1.json"),
  token: local("test/LocalUsdc.sol/LocalUsdc.json"),
};
fs.writeFileSync(
  path.resolve(__dirname, "../src/lib/artifacts.json"),
  JSON.stringify(
    Object.fromEntries(
      Object.entries(items).map(([k, v]) => [
        k,
        {
          abi: v.abi,
          ...(k === "proxy" ? { deployedBytecode: v.deployedBytecode } : {}),
          ...(k === "token"
            ? { runtimeHash: keccak256(v.deployedBytecode) }
            : {}),
        },
      ]),
    ),
  ),
);
