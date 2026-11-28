import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import WalletManagementPanel from "../src/components/wallet-management-panel";

const mocks = vi.hoisted(() => ({
  connectWallet: vi.fn(),
  saveWallet: vi.fn(),
  requestOtp: vi.fn(),
  verifyOtp: vi.fn(),
  invalidateQueries: vi.fn(),
  networkRefetch: vi.fn(),
  walletRefetch: vi.fn(),
  walletItems: [] as Array<{
    id: string;
    networkId: string;
    networkName: string;
    address: string;
    createdAt: string;
    updatedAt: string;
  }>,
  items: [
    { id: "ethereum", name: "Ethereum", family: "evm", chainId: "1" },
    { id: "solana", name: "Solana", family: "solana", chainId: null },
    { id: "tron", name: "TRON", family: "tron", chainId: null },
    { id: "bitcoin", name: "Bitcoin", family: "bitcoin_utxo", chainId: null },
    { id: "stellar", name: "Stellar", family: "stellar", chainId: null },
    { id: "near-protocol", name: "NEAR Protocol", family: "near", chainId: null },
  ].map((network) => ({
    ...network,
    addressFormat: "network_specific",
    integrationStatus: "configuration_required",
  })),
}));

vi.mock("@workspace/api-client-react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@workspace/api-client-react")>();
  return {
    ...actual,
    useGetBlockchainNetworks: () => ({
      data: { items: mocks.items },
      isLoading: false,
      isError: false,
      refetch: mocks.networkRefetch,
    }),
    useListAccountWallets: () => ({
      data: { items: mocks.walletItems },
      isLoading: false,
      isError: false,
      refetch: mocks.walletRefetch,
    }),
    useSaveAccountWallet: () => ({ mutateAsync: mocks.saveWallet, isPending: false }),
    useRequestWalletAddressChangeOtp: () => ({ mutateAsync: mocks.requestOtp, isPending: false }),
    useVerifyWalletAddressChangeOtp: () => ({ mutateAsync: mocks.verifyOtp, isPending: false }),
  };
});

vi.mock("@tanstack/react-query", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-query")>();
  return { ...actual, useQueryClient: () => ({ invalidateQueries: mocks.invalidateQueries }) };
});

vi.mock("../src/lib/wallet-connectors", () => ({
  connectInjectedWallet: mocks.connectWallet,
}));

beforeEach(() => {
  mocks.connectWallet.mockReset();
  mocks.saveWallet.mockReset();
  mocks.requestOtp.mockReset();
  mocks.verifyOtp.mockReset();
  mocks.invalidateQueries.mockReset();
  mocks.networkRefetch.mockReset();
  mocks.walletRefetch.mockReset();
  mocks.walletItems = [];
  mocks.saveWallet.mockResolvedValue({
    wallet: {
      id: "wallet-1",
      networkId: "ethereum",
      networkName: "Ethereum",
      address: "0x000000000000000000000000000000000000dead",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  });
  mocks.requestOtp.mockResolvedValue({
    message: "A verification code was sent to your email.",
    expiresAt: new Date(Date.now() + 600000).toISOString(),
    resendAvailableAt: new Date(Date.now() + 60000).toISOString(),
  });
  mocks.verifyOtp.mockResolvedValue({
    wallet: {
      id: "wallet-1",
      networkId: "ethereum",
      networkName: "Ethereum",
      address: "0x000000000000000000000000000000000000beef",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  });
});

test("initial connection saves the provider address for the selected network", async () => {
  mocks.connectWallet.mockResolvedValue("0x000000000000000000000000000000000000dead");
  render(<WalletManagementPanel initialNetworkName="Ethereum" />);

  fireEvent.click(await screen.findByRole("button", { name: "Connect browser wallet" }));

  await waitFor(() => expect(mocks.saveWallet).toHaveBeenCalledWith({
    networkId: "ethereum",
    data: { address: "0x000000000000000000000000000000000000dead" },
  }));
  expect(await screen.findByText("Ethereum wallet connected and saved to your account.")).toBeInTheDocument();
  expect(mocks.invalidateQueries).toHaveBeenCalled();
});

test("changing a saved wallet waits for email OTP before confirming the new address", async () => {
  mocks.walletItems = [{
    id: "wallet-1",
    networkId: "ethereum",
    networkName: "Ethereum",
    address: "0x000000000000000000000000000000000000dead",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }];
  mocks.connectWallet.mockResolvedValue("0x000000000000000000000000000000000000beef");
  render(<WalletManagementPanel initialNetworkName="Ethereum" />);

  fireEvent.click(await screen.findByRole("button", { name: "Connect a different wallet" }));

  await waitFor(() => expect(mocks.requestOtp).toHaveBeenCalledWith({
    networkId: "ethereum",
    data: { address: "0x000000000000000000000000000000000000beef" },
  }));
  expect(mocks.saveWallet).not.toHaveBeenCalled();
  expect(await screen.findByTestId("form-wallet-change-otp")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Email verification code"), { target: { value: "123456" } });
  fireEvent.submit(screen.getByTestId("form-wallet-change-otp"));

  await waitFor(() => expect(mocks.verifyOtp).toHaveBeenCalledWith({
    networkId: "ethereum",
    data: { code: "123456" },
  }));
  expect(await screen.findByText("Ethereum wallet address changed after email verification.")).toBeInTheDocument();
});
