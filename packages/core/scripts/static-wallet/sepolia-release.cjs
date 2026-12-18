// Offline unsigned transaction builder. No account, provider, or signing support.
const {
  encodeDeployData,
  encodeFunctionData,
  getContractAddress,
  keccak256,
  toHex,
} = require("viem");
const { implementations } = require("./implementations.cjs");
const createCall = require("@safe-global/safe-smart-account/build/artifacts/contracts/libraries/CreateCall.sol/CreateCall.json");
const profile = {
  singleton: "0xFf51A5898e281Db6DfC7855790607438dF2ca44b",
  standardModule: "0x75cf11467937ce3F2f357CE24ffc3DBF8fD5c226",
  entryPoint: "0x0000000071727De22E5E9d8BAf0edAc6f37da032",
  token: "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238",
  paymaster: "0x777777777777AeC03fd955926DbF81597e66834C",
};
const to = "0x2Ef5ECfbea521449E4De05EDB1ce63B75eDA90B4";
const salt = keccak256(toHex("static-wallet:11155111:proxy-v2"));
const manifest = { hashes: {} };
const transactions = implementations(profile).map(
  ({ name, artifact, args, hash }) => {
    const bytecode = encodeDeployData({
      abi: artifact.abi,
      bytecode: artifact.bytecode,
      args,
    });
    manifest[name] = getContractAddress({
      opcode: "CREATE2",
      from: to,
      salt,
      bytecode,
    });
    manifest.hashes[name] = hash;
    const data = encodeFunctionData({
      abi: createCall.abi,
      functionName: "performCreate2",
      args: [0n, bytecode, salt],
    });
    return { name, chainId: 11155111, to, data, value: "0x0" };
  },
);
if (require.main === module)
  console.log(
    JSON.stringify(
      process.argv.includes("--manifest")
        ? manifest
        : { profile, manifest, transactions },
      null,
      2,
    ),
  );
module.exports = { profile, manifest, transactions };
