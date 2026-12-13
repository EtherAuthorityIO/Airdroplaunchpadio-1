import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, test, vi } from 'vitest';
import AdminProjectPricingPayments from '../src/components/admin-project-pricing-payments';

const mocks = vi.hoisted(() => ({
  createMethod: vi.fn(),
  setAmount: vi.fn(),
  verify: vi.fn(),
}));

const plans = Array.from({ length: 6 }, (_, index) => ({
  planNumber: index + 1,
  name: `Plan ${index + 1}`,
  description: null,
  priceUsd: '10.00',
  isActive: index === 0,
  displayOrder: index + 1,
}));
const method = {
  id: 'payment-method-1',
  label: 'Ethereum mainnet',
  networkId: 'ethereum',
  currencySymbol: 'ETH',
  assetType: 'native',
  tokenContractAddress: null,
  tokenDecimals: 18,
  receivingAddress: '0x1111111111111111111111111111111111111111',
  instructions: null,
  isActive: true,
};
const amounts = [{ planNumber: 1, paymentMethodId: method.id, tokenAmount: '0.5' }];
const paymentQueue = [{
  id: 'payment-1',
  receiptNumber: 'ALP-TEST',
  projectId: 'project-1',
  projectName: 'Test project',
  ownerEmail: 'owner@example.test',
  planNumber: 1,
  planName: 'Plan 1',
  usdAmount: '10.00',
  paymentMethodId: method.id,
  paymentMethodLabel: method.label,
  networkId: method.networkId,
  currencySymbol: method.currencySymbol,
  tokenAmount: '0.5',
  receivingAddress: method.receivingAddress,
  transactionHash: `0x${'a'.repeat(64)}`,
  proofObjectPath: null,
  status: 'manual_review',
  verificationType: null,
  verificationReason: 'This network requires manual review.',
  submittedAt: '2026-12-13T10:00:00.000Z',
  verifiedAt: null,
}];

vi.mock('@workspace/api-client-react', () => ({
  getGetAdminProjectPaymentProofUrlQueryKey: (id: string) => ['payment-proof', id],
  getGetAdminProjectPricingQueryKey: () => ['admin-pricing'],
  getListAdminProjectPaymentsQueryKey: () => ['admin-payments'],
  useCreateAdminProjectPaymentMethod: () => ({ isPending: false, mutateAsync: mocks.createMethod }),
  useGetAdminProjectPaymentProofUrl: () => ({ isPending: false, isError: false, data: { url: 'https://example.test/proof' }, refetch: vi.fn() }),
  useGetAdminProjectPricing: () => ({ data: { plans, paymentMethods: [method], amounts }, isLoading: false, isError: false, refetch: vi.fn() }),
  useGetBlockchainNetworks: () => ({ data: { items: [{ id: 'ethereum', name: 'Ethereum', family: 'evm' }] }, isLoading: false, isError: false, refetch: vi.fn() }),
  useListAdminProjectPayments: () => ({ data: { items: paymentQueue }, isPending: false, isError: false, isFetching: false, refetch: vi.fn() }),
  useSetAdminProjectPlanPaymentAmount: () => ({ isPending: false, mutateAsync: mocks.setAmount }),
  useUpdateAdminProjectPaymentMethod: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useUpdateAdminProjectPricingPlan: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useVerifyAdminProjectPayment: () => ({ isPending: false, mutateAsync: mocks.verify }),
}));

function renderAdminPricing() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><AdminProjectPricingPayments /></QueryClientProvider>);
}

afterEach(() => {
  mocks.createMethod.mockReset();
  mocks.setAmount.mockReset();
  mocks.verify.mockReset();
});

test('Admin can save an exact plan-token amount and create a payment destination', async () => {
  mocks.setAmount.mockResolvedValue({});
  mocks.createMethod.mockResolvedValue({});
  renderAdminPricing();

  const amountSection = screen.getByTestId('admin-plan-payment-amounts');
  const amount = within(amountSection).getAllByLabelText(/Ethereum mainnet \/ ETH/)[0];
  fireEvent.change(amount, { target: { value: '0.75' } });
  fireEvent.click(within(amountSection).getAllByRole('button', { name: 'Save' })[0]);
  await waitFor(() => expect(mocks.setAmount).toHaveBeenCalledWith({
    planNumber: 1,
    methodId: method.id,
    data: { tokenAmount: '0.75' },
  }));

  fireEvent.change(screen.getByLabelText('Method label'), { target: { value: 'Ethereum backup' } });
  fireEvent.change(screen.getByLabelText('Network'), { target: { value: 'ethereum' } });
  fireEvent.change(screen.getByLabelText('Currency symbol'), { target: { value: 'ETH' } });
  fireEvent.change(screen.getByLabelText('Receiving address'), { target: { value: '0x2222222222222222222222222222222222222222' } });
  fireEvent.click(screen.getByRole('button', { name: 'Create method' }));
  await waitFor(() => expect(mocks.createMethod).toHaveBeenCalledWith({
    data: expect.objectContaining({
      label: 'Ethereum backup',
      networkId: 'ethereum',
      currencySymbol: 'ETH',
      receivingAddress: '0x2222222222222222222222222222222222222222',
    }),
  }));
});

test('Admin must enter an audit reason before confirming a manual-review payment', async () => {
  mocks.verify.mockResolvedValue({ status: 'confirmed', verificationType: 'manual' });
  renderAdminPricing();

  expect(await screen.findByText('Manual review · this is not a live RPC confirmation. Review the transaction details and record a reason for the decision.')).toBeVisible();
  fireEvent.change(screen.getByLabelText(/Audit reason/), { target: { value: 'Verified using the official network explorer.' } });
  fireEvent.click(screen.getByRole('button', { name: 'Record confirm' }));

  await waitFor(() => expect(mocks.verify).toHaveBeenCalledWith({
    paymentId: paymentQueue[0].id,
    data: { decision: 'confirm', reason: 'Verified using the official network explorer.' },
  }));
});
