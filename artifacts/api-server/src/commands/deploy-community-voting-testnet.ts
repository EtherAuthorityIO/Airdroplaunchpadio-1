import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import solc from "solc";
import {
  createPublicClient,
  createWalletClient,
  encodeDeployData,
  getAddress,
  http,
  type Address,
  type Hex,
} from "viem";
import { bscTestnet } from "viem/chains";
import { privateKeyToAccount } from "viem/accounts";
import { communityVotingAbi } from "@workspace/community-voting-contract";

const deploymentConfirmation = "DEPLOY_TO_BSC_TESTNET";

async function main(): Promise<void> {
  if (process.env.APP_ENV !== "development" || process.env.NODE_ENV === "production") {
    throw new Error("Deployment is restricted to the development environment.");
  }
  if (process.env.CONFIRM_BSC_TESTNET_DEPLOYMENT !== deploymentConfirmation) {
    throw new Error(`Set CONFIRM_BSC_TESTNET_DEPLOYMENT=${deploymentConfirmation} only after authorizing a public Testnet deployment.`);
  }

  const rpcUrl = process.env.BSC_TESTNET_RPC_URL;
  const deployerKey = process.env.BSC_TESTNET_DEPLOYER_PRIVATE_KEY;
  const authorizerKey = process.env.EVOTING_AUTHORIZER_PRIVATE_KEY;
  const ownerInput = process.env.COMMUNITY_VOTING_CONTRACT_OWNER_ADDRESS;
  if (!rpcUrl || !deployerKey || !authorizerKey || !ownerInput) {
    throw new Error("BSC Testnet RPC, deployer, voting authorizer, and contract-owner configuration are required.");
  }
  const rpc = new URL(rpcUrl);
  if (rpc.protocol !== "https:" || rpc.username || rpc.password) {
    throw new Error("Use an HTTPS BNB Testnet RPC endpoint without credentials embedded in its URL.");
  }

  const owner = getAddress(ownerInput) as Address;
  const deployer = privateKeyToAccount(deployerKey as Hex);
  const authorizer = privateKeyToAccount(authorizerKey as Hex);
  const source = await readFile(resolve(process.cwd(), "../../contracts/CommunityVoting.sol"), "utf8");
  const compiled = JSON.parse(solc.compile(JSON.stringify({
    language: "Solidity",
    sources: { "CommunityVoting.sol": { content: source } },
    settings: {
      optimizer: { enabled: true, runs: 200 },
      viaIR: true,
      outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } },
    },
  }))) as {
    errors?: Array<{ severity: string; formattedMessage: string }>;
    contracts?: Record<string, Record<string, {
      abi: typeof communityVotingAbi;
      evm: { bytecode: { object: string } };
    }>>;
  };
  const compilerErrors = (compiled.errors ?? []).filter((diagnostic) => diagnostic.severity === "error");
  if (compilerErrors.length || !compiled.contracts?.["CommunityVoting.sol"]?.CommunityVoting) {
    throw new Error(`CommunityVoting failed to compile: ${compilerErrors.map((error) => error.formattedMessage).join("\n")}`);
  }
  const artifact = compiled.contracts["CommunityVoting.sol"].CommunityVoting;
  const bytecode = `0x${artifact.evm.bytecode.object}` as Hex;
  const publicClient = createPublicClient({ chain: bscTestnet, transport: http(rpc.toString()) });
  const walletClient = createWalletClient({ account: deployer, chain: bscTestnet, transport: http(rpc.toString()) });

  if (await publicClient.getChainId() !== 97) {
    throw new Error("The configured RPC is not connected to BNB Smart Chain Testnet (chain ID 97).");
  }
  const estimatedGas = await publicClient.estimateGas({
    account: deployer.address,
    data: encodeDeployData({ abi: artifact.abi, bytecode, args: [owner, authorizer.address] }),
  });
  const fee = await publicClient.estimateFeesPerGas();
  const maximumFeePerGas = fee.maxFeePerGas ?? fee.gasPrice;
  if (maximumFeePerGas === undefined || await publicClient.getBalance({ address: deployer.address }) < estimatedGas * maximumFeePerGas) {
    throw new Error("The deployer does not have enough BNB Testnet balance for the estimated deployment gas.");
  }

  const hash = await walletClient.deployContract({
    abi: artifact.abi,
    bytecode,
    args: [owner, authorizer.address],
  });
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success" || !receipt.contractAddress) {
    throw new Error("The BNB Testnet deployment did not produce a successful contract receipt.");
  }
  const contractAddress = getAddress(receipt.contractAddress);
  const [version, deployedOwner, deployedAuthorizer, code] = await Promise.all([
    publicClient.readContract({ address: contractAddress, abi: artifact.abi, functionName: "contractVersion" }),
    publicClient.readContract({ address: contractAddress, abi: artifact.abi, functionName: "owner" }),
    publicClient.readContract({ address: contractAddress, abi: artifact.abi, functionName: "voteAuthorizer" }),
    publicClient.getCode({ address: contractAddress }),
  ]);
  if (version !== 3n || deployedOwner.toLowerCase() !== owner.toLowerCase()
    || deployedAuthorizer.toLowerCase() !== authorizer.address.toLowerCase() || !code || code === "0x") {
    throw new Error("The deployed contract failed its version, owner, authorizer, or bytecode verification.");
  }

  console.log(JSON.stringify({
    chainId: 97,
    contractAddress,
    contractVersion: Number(version),
    owner: deployedOwner,
    voteAuthorizer: deployedAuthorizer,
    deploymentTransactionHash: hash,
    blockNumber: Number(receipt.blockNumber),
  }, null, 2));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "BNB Testnet deployment failed.");
  process.exitCode = 1;
});
