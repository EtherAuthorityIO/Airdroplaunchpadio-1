import { getBlockchainNetwork } from "./blockchain";
import { getPublicRpcNetworkConfig } from "./campaign-gas-estimate";

type PaymentMethodForVerification = {
  networkId: string;
  assetType: "native" | "token";
  tokenContractAddress: string | null;
  tokenDecimals: number;
  receivingAddress: string;
};

export type PaymentVerificationResult =
  | { status: "confirmed"; details: Record<string, string | number | boolean | null> }
  | { status: "submitted"; reason: string; details: Record<string, string | number | boolean | null> }
  | { status: "manual_review"; reason: string; details: Record<string, string | number | boolean | null> }
  | { status: "rejected"; reason: string; details: Record<string, string | number | boolean | null> };

type JsonRpcResponse<T> = { result?: T; error?: { message?: string } };

async function rpc<T>(url: string, method: string, params: unknown[]): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: AbortSignal.timeout(12_000),
    });
  } catch {
    throw new Error("The public RPC could not be reached.");
  }
  if (!response.ok) throw new Error("The public RPC did not return a successful response.");
  let body: JsonRpcResponse<T>;
  try {
    body = await response.json() as JsonRpcResponse<T>;
  } catch {
    throw new Error("The public RPC returned an unreadable response.");
  }
  if (body.error || body.result === undefined) {
    throw new Error("The public RPC could not verify the transaction.");
  }
  return body.result;
}

function decimalToBaseUnits(amount: string, decimals: number): bigint | null {
  if (!/^\d+(?:\.\d+)?$/.test(amount) || decimals < 0 || decimals > 36) return null;
  const [whole, originalFraction = ""] = amount.split(".");
  const fraction = originalFraction.replace(/0+$/, "");
  if (fraction.length > decimals) return null;
  const digits = `${whole}${fraction.padEnd(decimals, "0")}`.replace(/^0+(?=\d)/, "");
  try {
    return BigInt(digits || "0");
  } catch {
    return null;
  }
}

function normalizeHex(value: unknown): string | null {
  return typeof value === "string" && /^0x[0-9a-f]+$/i.test(value) ? value.toLowerCase() : null;
}

function mismatch(reason: string, details: Record<string, string | number | boolean | null> = {}): PaymentVerificationResult {
  return { status: "rejected", reason, details };
}

export async function verifyEvmProjectPayment(
  method: PaymentMethodForVerification,
  transactionHash: string,
  expectedAmount: string,
): Promise<PaymentVerificationResult> {
  const network = getBlockchainNetwork(method.networkId);
  if (network?.family !== "evm") {
    return {
      status: "manual_review",
      reason: "This network has no automated EVM payment verifier.",
      details: { networkId: method.networkId },
    };
  }
  const rpcConfig = getPublicRpcNetworkConfig(method.networkId);
  if (!rpcConfig) {
    return {
      status: "manual_review",
      reason: "This EVM network has no configured live RPC verifier.",
      details: { networkId: method.networkId },
    };
  }
  if (!/^0x[0-9a-f]{64}$/i.test(transactionHash)) {
    return mismatch("Enter a valid 32-byte EVM transaction hash.");
  }
  const amount = decimalToBaseUnits(expectedAmount, method.assetType === "native" ? 18 : method.tokenDecimals);
  if (amount === null || amount <= 0n) {
    return mismatch("The configured token amount cannot be represented at the configured token precision.");
  }
  try {
    const chainIdHex = await rpc<string>(rpcConfig.url, "eth_chainId", []);
    if (BigInt(chainIdHex) !== rpcConfig.chainId) {
      throw new Error("The public RPC reported a different blockchain network.");
    }
    const transaction = await rpc<{
      to?: string | null;
      value?: string;
      chainId?: string;
      input?: string;
    } | null>(rpcConfig.url, "eth_getTransactionByHash", [transactionHash]);
    if (!transaction) {
      return { status: "submitted", reason: "The transaction is not visible on the selected network yet.", details: { networkId: method.networkId } };
    }
    if (transaction.chainId && BigInt(transaction.chainId) !== rpcConfig.chainId) {
      return mismatch("The transaction belongs to a different network.", { networkId: method.networkId });
    }
    const receipt = await rpc<{
      status?: string;
      blockNumber?: string;
      logs?: Array<{ address?: string; topics?: string[]; data?: string }>;
    } | null>(rpcConfig.url, "eth_getTransactionReceipt", [transactionHash]);
    if (!receipt) {
      return { status: "submitted", reason: "The transaction is awaiting a mined receipt.", details: { networkId: method.networkId } };
    }
    if (receipt.status !== "0x1") {
      return mismatch("The transaction receipt does not show a successful transfer.", { networkId: method.networkId });
    }

    if (method.assetType === "native") {
      if (transaction.to?.toLowerCase() !== method.receivingAddress.toLowerCase()) {
        return mismatch("The transaction recipient does not match the configured receiving wallet.", { networkId: method.networkId });
      }
      if (normalizeHex(transaction.value) === null || BigInt(transaction.value!) !== amount) {
        return mismatch("The native token amount does not match the configured plan amount.", { networkId: method.networkId });
      }
    } else {
      if (!method.tokenContractAddress || transaction.to?.toLowerCase() !== method.tokenContractAddress.toLowerCase()) {
        return mismatch("The transaction does not call the configured token contract.", { networkId: method.networkId });
      }
      const decimalsHex = await rpc<string>(rpcConfig.url, "eth_call", [
        { to: method.tokenContractAddress, data: "0x313ce567" },
        "latest",
      ]);
      if (Number.parseInt(decimalsHex, 16) !== method.tokenDecimals) {
        return mismatch("The configured token precision does not match the token contract.", { networkId: method.networkId });
      }
      const transferTopic = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
      const recipientTopic = `0x${method.receivingAddress.slice(2).toLowerCase().padStart(64, "0")}`;
      const zeroAddressTopic = `0x${"0".repeat(64)}`;
      const matchingLogs = (receipt.logs ?? []).filter((log) => (
        log.address?.toLowerCase() === method.tokenContractAddress?.toLowerCase()
        && log.topics?.[0]?.toLowerCase() === transferTopic
        && /^0x[0-9a-f]{64}$/i.test(log.topics?.[1] ?? "")
        && log.topics?.[1]?.toLowerCase() !== zeroAddressTopic
        && log.topics?.[1]?.toLowerCase() !== recipientTopic
        && log.topics?.[2]?.toLowerCase() === recipientTopic
        && /^0x[0-9a-f]{64}$/i.test(log.data ?? "")
      ));
      const receivedAmount = matchingLogs.reduce((total, log) => total + BigInt(log.data!), 0n);
      if (!matchingLogs.length || receivedAmount !== amount) {
        return mismatch("No successful token transfer to the configured wallet matches the plan amount.", { networkId: method.networkId });
      }
    }

    const blockNumber = receipt.blockNumber && normalizeHex(receipt.blockNumber)
      ? Number.parseInt(receipt.blockNumber, 16)
      : null;
    return {
      status: "confirmed",
      details: {
        networkId: method.networkId,
        chainId: Number(rpcConfig.chainId),
        blockNumber,
        transactionHash: transactionHash.toLowerCase(),
        verificationSource: rpcConfig.source,
      },
    };
  } catch (error) {
    return {
      status: "submitted",
      reason: error instanceof Error ? error.message : "The public RPC could not verify the transaction.",
      details: { networkId: method.networkId, verificationUnavailable: true },
    };
  }
}
