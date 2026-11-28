import { afterEach, expect, test, vi } from "vitest";
import { connectInjectedWallet } from "../src/lib/wallet-connectors";

afterEach(() => {
  Reflect.deleteProperty(window, "ethereum");
});

test("EVM wallet is checked against the campaign chain before its address is accepted", async () => {
  const providerRequest = vi.fn(async ({ method }: { method: string }) => {
    if (method === "eth_chainId") return "0x1";
    if (method === "eth_requestAccounts") return ["0x000000000000000000000000000000000000dead"];
    throw new Error(`Unexpected wallet method: ${method}`);
  });
  Object.defineProperty(window, "ethereum", { configurable: true, value: { request: providerRequest } });

  const address = await connectInjectedWallet({
    id: "ethereum",
    name: "Ethereum",
    family: "evm",
    chainId: "1",
  });

  expect(address).toBe("0x000000000000000000000000000000000000dead");
  expect(providerRequest).toHaveBeenCalledWith({ method: "eth_chainId" });
  expect(providerRequest).toHaveBeenCalledWith({ method: "eth_requestAccounts" });
});

test("EVM wallet switches to the exact configured campaign chain before returning an address", async () => {
  let currentChain = "0x1";
  const providerRequest = vi.fn(async ({ method, params }: { method: string; params?: unknown[] }) => {
    if (method === "eth_chainId") return currentChain;
    if (method === "wallet_switchEthereumChain") {
      currentChain = (params?.[0] as { chainId: string }).chainId;
      return null;
    }
    if (method === "eth_requestAccounts") return ["0x000000000000000000000000000000000000dead"];
    throw new Error(`Unexpected wallet method: ${method}`);
  });
  Object.defineProperty(window, "ethereum", { configurable: true, value: { request: providerRequest } });

  await connectInjectedWallet({
    id: "base",
    name: "Base",
    family: "evm",
    chainId: "8453",
  });

  expect(providerRequest).toHaveBeenCalledWith({
    method: "wallet_switchEthereumChain",
    params: [{ chainId: "0x2105" }],
  });
  expect(currentChain).toBe("0x2105");
});

test("EVM wallet connection fails visibly when the provider is absent", async () => {
  await expect(connectInjectedWallet({
    id: "ethereum",
    name: "Ethereum",
    family: "evm",
    chainId: "1",
  })).rejects.toThrow(/No EVM browser wallet was found/);
});
