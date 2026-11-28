import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import AdminBlockchainPanel from '../src/components/admin-blockchain-panel';

const mocks = vi.hoisted(() => ({
  refetch: vi.fn(),
  items: [
    ['ethereum', 'Ethereum', 'evm', '1', 'evm_hex'],
    ['solana', 'Solana', 'solana', null, 'solana_base58'],
    ['base', 'Base', 'evm', '8453', 'evm_hex'],
    ['tron', 'TRON', 'tron', null, 'tron_base58'],
    ['bnb-smart-chain', 'BNB Smart Chain', 'evm', '56', 'evm_hex'],
    ['hyperliquid', 'Hyperliquid', 'hyperliquid', null, 'network_specific'],
    ['bitcoin', 'Bitcoin', 'bitcoin_utxo', null, 'bitcoin_script'],
    ['arbitrum-one', 'Arbitrum One', 'evm', '42161', 'evm_hex'],
    ['robinhood', 'Robinhood', 'evm', null, 'evm_hex'],
    ['monad', 'Monad', 'evm', null, 'evm_hex'],
    ['polygon-pos', 'Polygon PoS', 'evm', '137', 'evm_hex'],
    ['ink', 'Ink', 'evm', null, 'evm_hex'],
    ['avalanche', 'Avalanche', 'evm', '43114', 'evm_hex'],
    ['stellar', 'Stellar', 'stellar', null, 'stellar_strkey'],
    ['near-protocol', 'NEAR Protocol', 'near', null, 'near_account'],
  ].map(([id, name, family, chainId, addressFormat]) => ({
    id, name, family, chainId, addressFormat, integrationStatus: 'configuration_required',
  })),
}));

vi.mock('@workspace/api-client-react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@workspace/api-client-react')>();
  return {
    ...actual,
    useGetBlockchainNetworks: () => ({
      data: { items: mocks.items },
      isPending: false,
      isFetching: false,
      isError: false,
      refetch: mocks.refetch,
    }),
  };
});

test('Admin can review all 15 networks and their honest integration status', () => {
  render(<AdminBlockchainPanel />);
  const list = screen.getByTestId('list-blockchain-networks');
  expect(within(list).getAllByRole('article')).toHaveLength(15);
  expect(screen.getByTestId('blockchain-network-hyperliquid')).toHaveTextContent('Configuration required');
  expect(screen.getByTestId('blockchain-network-bitcoin')).toHaveTextContent('Bitcoin / UTXO');
  expect(screen.getByText(/No address, RPC endpoint, signing key, balance, or transaction result is fabricated/)).toBeInTheDocument();
});

test('network configuration refresh action re-fetches the catalog', () => {
  render(<AdminBlockchainPanel />);
  fireEvent.click(screen.getByTestId('button-refresh-blockchain-networks'));
  expect(mocks.refetch).toHaveBeenCalledOnce();
});
