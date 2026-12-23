// Shared local and Sepolia release inputs. The constructor locks each implementation.
const { keccak256, zeroAddress, toHex } = require("viem");
const path = require("node:path");
const root = path.resolve(__dirname, "../../artifacts");
const factoryPath =
  "@gnosis-guild/zodiac-core/contracts/factory/ModuleProxyFactory.sol/ModuleProxyFactory";
const routerPath = "contracts/Safe4337InstantRouter.sol/Safe4337InstantRouter";

function implementations(m) {
  const params = {
    moduleFactory: [factoryPath, []],
    routerImplementation: [
      routerPath,
      [m.singleton, m.standardModule, m.entryPoint, m.token, m.paymaster],
    ],
    guardImplementation: [
      "contracts/TieredSpendingGuard4337.sol/TieredSpendingGuard4337",
      [
        [m.singleton, m.singleton, zeroAddress, m.singleton, 86400n, 0n],
        keccak256("0x"),
      ],
    ],
    delayImplementation: [
      "contracts/test/ZodiacDelayV1_1_1.sol/ZodiacDelayV1_1_1",
      [m.singleton, m.singleton, m.singleton, 120n, 600n],
    ],
  };
  return Object.entries(params).map(([name, [file, args]]) => {
    const artifact = require(path.join(root, file + ".json"));
    const runtime = Buffer.from(artifact.deployedBytecode.slice(2), "hex");
    if (file === routerPath) {
      // Derive the exact runtime locally, including solc's immutable offsets.
      const debug = require(path.join(root, file + ".dbg.json"));
      const { output } = require(
        path.resolve(root, path.dirname(file), debug.buildInfo),
      );
      const refs =
        output.contracts[artifact.sourceName][artifact.contractName].evm
          .deployedBytecode.immutableReferences;
      const values = {
        STANDARD_MODULE: m.standardModule,
        ENTRY_POINT: m.entryPoint,
        TOKEN: m.token,
        PAYMASTER: m.paymaster,
      };
      for (const [id, positions] of Object.entries(refs)) {
        const node = Object.values(output.sources)
          .flatMap((s) => s.ast.nodes)
          .flatMap((n) => n.nodes || [])
          .find((n) => n.id === Number(id));
        if (!values[node.name]) throw Error("Unexpected immutable");
        for (const { start, length } of positions) {
          if (length !== 32) throw Error("Unexpected immutable size");
          Buffer.from(values[node.name].slice(2), "hex").copy(
            runtime,
            start + 12,
          );
        }
      }
    }
    return { name, artifact, args, hash: keccak256(toHex(runtime)) };
  });
}
module.exports = { implementations };
