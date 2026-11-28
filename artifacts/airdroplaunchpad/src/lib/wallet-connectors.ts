import type { BlockchainNetwork } from "@workspace/api-client-react";
import type { WalletSelector } from "@near-wallet-selector/core";

type WalletNetwork = Pick<BlockchainNetwork, "id" | "name" | "family" | "chainId">;
type Eip1193Provider = {
  request: (request: { method: string; params?: unknown[] }) => Promise<unknown>;
};
type SolanaProvider = {
  isPhantom?: boolean;
  isSolana?: boolean;
  publicKey?: { toString: () => string } | null;
  connect: () => Promise<{ publicKey?: { toString: () => string } }>;
};
type TronWebLike = {
  defaultAddress?: { base58?: string; hex?: string };
  fullNode?: { host?: string };
  address?: { fromHex?: (value: string) => string };
};
type TronProvider = {
  request?: (request: { method: string; params?: unknown[] }) => Promise<unknown>;
  tronWeb?: TronWebLike | false;
};
type UnisatProvider = {
  requestAccounts: () => Promise<string[]>;
  getNetwork: () => Promise<string>;
};

declare global {
  interface Window {
    ethereum?: Eip1193Provider;
    phantom?: { ethereum?: Eip1193Provider; solana?: SolanaProvider };
    solana?: SolanaProvider;
    tron?: TronProvider;
    tronLink?: TronProvider;
    unisat?: UnisatProvider;
  }
}

let nearSelectorPromise: Promise<WalletSelector> | null = null;

function providerErrorMessage(error: unknown): string {
  if (typeof error === "object" && error !== null && "message" in error && typeof error.message === "string") {
    return error.message;
  }
  return "The wallet connection was not completed.";
}

function errorCode(error: unknown): number | undefined {
  if (typeof error === "object" && error !== null && "code" in error && typeof error.code === "number") {
    return error.code;
  }
  return undefined;
}

async function connectEvm(network: WalletNetwork): Promise<string> {
  const provider = window.ethereum ?? window.phantom?.ethereum;
  if (!provider) throw new Error("No EVM browser wallet was found. Install or enable an EVM wallet extension and try again.");
  if (!network.chainId) throw new Error(`${network.name} does not have a configured wallet chain ID yet.`);

  const expectedChainId = BigInt(network.chainId);
  const expectedHex = `0x${expectedChainId.toString(16)}`;
  let currentChainId = await provider.request({ method: "eth_chainId" });
  if (typeof currentChainId !== "string") throw new Error("The wallet did not return its active network.");
  if (BigInt(currentChainId) !== expectedChainId) {
    try {
      await provider.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: expectedHex }],
      });
    } catch (error) {
      const code = errorCode(error);
      if (code === 4001) throw new Error("The network switch was declined. Select the requested network in your wallet and try again.");
      if (code === 4902) throw new Error(`${network.name} is not added to this wallet yet. Add the network in the wallet extension, then retry.`);
      throw new Error(providerErrorMessage(error));
    }
    currentChainId = await provider.request({ method: "eth_chainId" });
    if (typeof currentChainId !== "string" || BigInt(currentChainId) !== expectedChainId) {
      throw new Error(`Your wallet is still on another network. Switch to ${network.name} and try again.`);
    }
  }

  const accounts = await provider.request({ method: "eth_requestAccounts" });
  if (!Array.isArray(accounts) || typeof accounts[0] !== "string") {
    throw new Error("The wallet did not provide an account address.");
  }
  return accounts[0];
}

async function connectSolana(): Promise<string> {
  const provider = window.phantom?.solana ?? window.solana;
  if (!provider?.connect) throw new Error("No Solana browser wallet was found. Install or enable Phantom and try again.");
  const connection = await provider.connect();
  const address = connection.publicKey?.toString() ?? provider.publicKey?.toString();
  if (!address) throw new Error("The Solana wallet did not provide an account address.");
  return address;
}

async function connectTron(): Promise<string> {
  const provider = window.tron ?? window.tronLink;
  if (!provider) throw new Error("No TRON browser wallet was found. Install or enable TronLink and try again.");
  if (provider.request) {
    await provider.request({ method: window.tron ? "eth_requestAccounts" : "tron_requestAccounts" });
  }
  const tronWeb = provider.tronWeb || window.tron?.tronWeb || window.tronLink?.tronWeb;
  if (!tronWeb) throw new Error("TronLink did not expose an active TRON account.");
  const host = tronWeb.fullNode?.host ?? "";
  if (/shasta|nile|testnet/i.test(host)) throw new Error("Your wallet is on a TRON test network. Switch to TRON mainnet and try again.");
  const address = tronWeb.defaultAddress?.base58
    ?? (tronWeb.defaultAddress?.hex ? tronWeb.address?.fromHex?.(tronWeb.defaultAddress.hex) : undefined);
  if (!address) throw new Error("The TRON wallet did not provide an account address.");
  return address;
}

async function connectBitcoin(): Promise<string> {
  const provider = window.unisat;
  if (!provider) throw new Error("No Bitcoin browser wallet was found. Install or enable UniSat and try again.");
  const network = await provider.getNetwork();
  if (network.toLowerCase() !== "livenet") {
    throw new Error("Your Bitcoin wallet is on a test network. Switch it to Bitcoin mainnet and try again.");
  }
  const accounts = await provider.requestAccounts();
  if (!accounts[0]) throw new Error("The Bitcoin wallet did not provide an account address.");
  return accounts[0];
}

async function connectStellar(): Promise<string> {
  const { getNetwork, requestAccess } = await import("@stellar/freighter-api");
  const access = await requestAccess();
  if (access.error) throw new Error(access.error.message);
  if (!access.address) throw new Error("Freighter did not provide a Stellar account address.");
  const network = await getNetwork();
  if (network.error) throw new Error(network.error.message);
  if (network.network !== "PUBLIC" && !network.networkPassphrase.includes("Public Global Stellar Network")) {
    throw new Error("Your Stellar wallet is not on the public network. Switch to Stellar Public Network and try again.");
  }
  return access.address;
}

async function getNearSelector(): Promise<WalletSelector> {
  if (!nearSelectorPromise) {
    nearSelectorPromise = Promise.all([
      import("@near-wallet-selector/core"),
      import("@near-wallet-selector/my-near-wallet"),
      import("@near-wallet-selector/meteor-wallet"),
    ]).then(([core, myNear, meteor]) => core.setupWalletSelector({
      network: "mainnet",
      modules: [myNear.setupMyNearWallet(), meteor.setupMeteorWallet()],
    }));
  }
  return nearSelectorPromise;
}

async function connectNear(): Promise<string> {
  const [selector, modalUi] = await Promise.all([
    getNearSelector(),
    import("@near-wallet-selector/modal-ui"),
  ]);
  const signedInAccount = selector.store.getState().accounts.find((account) => account.active)
    ?? selector.store.getState().accounts[0];
  if (signedInAccount?.accountId) return signedInAccount.accountId;

  return new Promise<string>((resolve, reject) => {
    let settled = false;
    let timer = 0;
    const finish = (address?: string, error?: Error) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      signedInSubscription.remove();
      modalHideSubscription.remove();
      modal.hide();
      if (address) resolve(address);
      else reject(error ?? new Error("The NEAR wallet connection was cancelled."));
    };
    const modal = modalUi.setupModal(selector, {
      description: "Connect a browser wallet for NEAR Protocol mainnet.",
    });
    const signedInSubscription = selector.on("signedIn", ({ accounts }) => {
      const account = accounts.find((item) => item.accountId);
      finish(account?.accountId, account ? undefined : new Error("The NEAR wallet did not provide an account ID."));
    });
    const modalHideSubscription = modal.on("onHide", () => {
      const account = selector.store.getState().accounts.find((item) => item.active)
        ?? selector.store.getState().accounts[0];
      finish(account?.accountId, new Error("The NEAR wallet connection was cancelled."));
    });
    timer = window.setTimeout(() => finish(undefined, new Error("NEAR wallet connection timed out. Reopen the wallet and try again.")), 5 * 60 * 1000);
    modal.show();
  });
}

export async function connectInjectedWallet(network: WalletNetwork): Promise<string> {
  try {
    switch (network.family) {
      case "evm":
      case "hyperliquid":
        return await connectEvm(network);
      case "solana":
        return await connectSolana();
      case "tron":
        return await connectTron();
      case "bitcoin_utxo":
        return await connectBitcoin();
      case "stellar":
        return await connectStellar();
      case "near":
        return await connectNear();
      default:
        throw new Error(`No browser wallet connector is configured for ${network.name}.`);
    }
  } catch (error) {
    if (error instanceof Error) throw error;
    throw new Error(providerErrorMessage(error));
  }
}
