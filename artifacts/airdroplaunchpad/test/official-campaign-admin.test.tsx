import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import type { ProjectCampaignSubmission } from '@workspace/api-client-react';
import OfficialCampaignAdmin from '../src/components/official-campaign-admin';

const mocks = vi.hoisted(() => ({
  adminQuery: vi.fn(),
  initializeMutation: vi.fn(),
  saveAsync: vi.fn(),
  controlMutation: vi.fn(),
  publishMutation: vi.fn(),
  announcementMutation: vi.fn(),
  invalidate: vi.fn(() => Promise.resolve()),
}));

vi.mock('@workspace/api-client-react', () => ({
  getGetAdminOfficialCampaignQueryKey: () => ['/api/admin/official-campaign'],
  getGetOfficialCampaignQueryKey: () => ['/api/official-campaign'],
  getListPublicProjectsQueryKey: () => ['/api/projects'],
  useGetAdminOfficialCampaign: mocks.adminQuery,
  useInitializeAdminOfficialCampaignSettings: () => ({ mutate: mocks.initializeMutation, isPending: false }),
  useSaveAdminOfficialCampaign: () => ({ mutateAsync: mocks.saveAsync, isPending: false }),
  useUpdateAdminOfficialCampaignControls: () => ({ mutate: mocks.controlMutation, isPending: false }),
  usePublishOfficialCampaignAnnouncement: () => ({ mutate: mocks.publishMutation, isPending: false }),
  useUpdateOfficialCampaignAnnouncement: () => ({ mutate: mocks.announcementMutation, isPending: false }),
}));

vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: mocks.invalidate }),
}));

vi.mock('@/components/project-desk-panel', () => ({
  CampaignConfigurationForm: ({ fixedCampaignName, onSubmit }: {
    fixedCampaignName: string;
    onSubmit: (payload: ProjectCampaignSubmission) => void;
  }) => <div>
    <p data-testid="fixed-official-name">{fixedCampaignName}</p>
    <button type="button" data-testid="button-submit-official-config" onClick={() => onSubmit({
      name: fixedCampaignName,
      description: 'Official Airdrop Launchpad promotional campaign configuration.',
      startsAt: '2030-01-01T00:00:00.000Z',
      endsAt: '2030-02-01T00:00:00.000Z',
      network: 'Ethereum',
      campaignContractAddress: null,
      tasks: [{
        type: 'other',
        name: 'Official action',
        instructions: 'Complete the configured official campaign action.',
        url: null,
        rewardAmount: '12',
        required: true,
      }],
      referralRewardAmount: '0',
      referralRewardDetails: null,
      tokenDistributionDetails: 'Distribution follows the official campaign terms.',
      gasPayer: 'user',
    })}>Save configuration</button>
  </div>,
}));

vi.mock('@/components/official-information-admin', () => ({
  default: () => <div data-testid="mock-official-information-admin" />,
}));

const announcementId = '9a31f437-3cae-44f2-a5d1-9b474b40ca8a';
const announcement = {
  id: announcementId,
  title: 'Campaign update',
  body: 'The official campaign is open.',
  isPublished: true,
  publishedAt: '2030-01-10T00:00:00.000Z',
  createdAt: '2030-01-10T00:00:00.000Z',
};
const configuredCampaign = {
  id: 'bdde830d-96a0-447f-b938-0f4b3e8fb99c',
  name: 'Airdrop Launchpad',
  description: 'Official Airdrop Launchpad promotional campaign configuration.',
  startsAt: '2030-01-01T00:00:00.000Z',
  endsAt: '2030-02-01T00:00:00.000Z',
  network: 'Ethereum',
  campaignContractAddress: null,
  tasks: [],
  referralRewardAmount: '0',
  referralRewardDetails: null,
  tokenDistributionDetails: 'Distribution follows the official campaign terms.',
  gasPayer: 'user',
  status: 'approved',
  isEnabled: false,
  isLocked: false,
};

function setConfiguredAdmin(isEnabled: boolean) {
  mocks.adminQuery.mockReturnValue({
    data: {
      name: 'Airdrop Launchpad',
      tokenSymbol: 'ALC',
      campaign: { ...configuredCampaign, isEnabled },
      isEnabled,
      website: '',
      socialLinks: [],
      announcements: [announcement],
    },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  });
  mocks.initializeMutation.mockImplementation((_variables, options) => options?.onSuccess?.());
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.adminQuery.mockReturnValue({
    data: {
      name: 'Airdrop Launchpad',
      tokenSymbol: 'ALC',
      campaign: null,
      isEnabled: false,
      website: '',
      socialLinks: [],
      announcements: [announcement],
    },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  });
  mocks.saveAsync.mockResolvedValue({});
  mocks.initializeMutation.mockImplementation((_variables, options) => options?.onSuccess?.());
  mocks.controlMutation.mockImplementation((_variables, options) => options?.onSuccess?.());
  mocks.publishMutation.mockImplementation((_variables, options) => options?.onSuccess?.());
  mocks.announcementMutation.mockImplementation((_variables, options) => options?.onSuccess?.());
});

test('Admin saves the fixed ALC configuration and official links, then refreshes public data', async () => {
  render(<OfficialCampaignAdmin />);

  expect(screen.getByTestId('fixed-official-name')).toHaveTextContent('Airdrop Launchpad');
  fireEvent.change(screen.getByTestId('input-official-website'), { target: { value: 'https://launchpad.example.test' } });
  fireEvent.click(screen.getByTestId('button-add-official-social-link'));
  fireEvent.change(screen.getByTestId('input-official-social-label-0'), { target: { value: 'Telegram' } });
  fireEvent.change(screen.getByTestId('input-official-social-url-0'), { target: { value: 'https://t.me/launchpad' } });

  await act(async () => {
    fireEvent.click(screen.getByTestId('button-submit-official-config'));
    await Promise.resolve();
  });

  expect(mocks.saveAsync).toHaveBeenCalledWith({
    data: expect.objectContaining({
      campaign: expect.objectContaining({ name: 'Airdrop Launchpad' }),
      website: 'https://launchpad.example.test',
      socialLinks: [{ label: 'Telegram', url: 'https://t.me/launchpad' }],
    }),
  });
  expect(mocks.invalidate).toHaveBeenCalledWith({ queryKey: ['/api/admin/official-campaign'] });
  expect(mocks.invalidate).toHaveBeenCalledWith({ queryKey: ['/api/official-campaign'] });
  expect(screen.getByTestId('status-official-admin-feedback-success')).toHaveTextContent('configuration saved');
});

test('Admin publishes and hides announcements and can enable the official campaign', async () => {
  setConfiguredAdmin(false);
  render(<OfficialCampaignAdmin />);
  fireEvent.change(screen.getByTestId('input-official-announcement-title'), { target: { value: 'Next update' } });
  fireEvent.change(screen.getByTestId('input-official-announcement-body'), { target: { value: 'A new official update.' } });

  await act(async () => {
    fireEvent.click(screen.getByTestId('button-publish-official-announcement'));
    await Promise.resolve();
  });
  expect(mocks.publishMutation).toHaveBeenCalledWith(
    { data: { title: 'Next update', body: 'A new official update.' } },
    expect.objectContaining({ onSuccess: expect.any(Function), onError: expect.any(Function) }),
  );

  await act(async () => {
    fireEvent.click(screen.getByTestId(`button-toggle-announcement-${announcementId}`));
    await Promise.resolve();
  });
  expect(mocks.announcementMutation).toHaveBeenCalledWith(
    { announcementId, data: { isPublished: false } },
    expect.objectContaining({ onSuccess: expect.any(Function), onError: expect.any(Function) }),
  );

  await act(async () => {
    fireEvent.click(screen.getByTestId('button-toggle-official-campaign'));
    await Promise.resolve();
  });
  expect(mocks.controlMutation).toHaveBeenCalledWith(
    { data: { isEnabled: true } },
    expect.objectContaining({ onSuccess: expect.any(Function), onError: expect.any(Function) }),
  );
});

test('Admin can pause an enabled official campaign', async () => {
  setConfiguredAdmin(true);
  render(<OfficialCampaignAdmin />);

  await act(async () => {
    fireEvent.click(screen.getByTestId('button-toggle-official-campaign'));
    await Promise.resolve();
  });
  expect(mocks.controlMutation).toHaveBeenCalledWith(
    { data: { isEnabled: false } },
    expect.objectContaining({ onSuccess: expect.any(Function), onError: expect.any(Function) }),
  );
});

test('Admin receives the actual control error and can copy it', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  setConfiguredAdmin(false);
  mocks.controlMutation.mockImplementation((_variables, options) => options?.onError?.({
    data: { error: { code: 'OFFICIAL_CAMPAIGN_DATES_EXPIRED', message: 'Update the campaign end time before enabling this expired campaign.' } },
  }));
  render(<OfficialCampaignAdmin />);

  fireEvent.click(screen.getByTestId('button-toggle-official-campaign'));
  expect(screen.getByTestId('status-official-admin-feedback-error')).toHaveTextContent('Update the campaign end time before enabling this expired campaign.');
  await act(async () => {
    fireEvent.click(screen.getByTestId('button-copy-official-admin-error'));
    await Promise.resolve();
  });
  expect(writeText).toHaveBeenCalledWith(expect.stringContaining('OFFICIAL_CAMPAIGN_DATES_EXPIRED'));
  expect(screen.getByTestId('button-copy-official-admin-error')).toHaveTextContent('Copied');
});

test('Admin can initialize only a missing empty settings record', async () => {
  mocks.adminQuery.mockReturnValue({
    data: undefined,
    error: { data: { error: { code: 'OFFICIAL_CAMPAIGN_UNAVAILABLE' } } },
    isLoading: false,
    isError: true,
    refetch: vi.fn(),
  });
  render(<OfficialCampaignAdmin />);

  expect(screen.getByText(/will not copy or enable campaign content/i)).toBeInTheDocument();
  await act(async () => {
    fireEvent.click(screen.getByTestId('button-initialize-official-campaign-settings'));
    await Promise.resolve();
  });

  expect(mocks.initializeMutation).toHaveBeenCalledWith(
    undefined,
    expect.objectContaining({ onSuccess: expect.any(Function), onError: expect.any(Function) }),
  );
  expect(mocks.invalidate).toHaveBeenCalledWith({ queryKey: ['/api/admin/official-campaign'] });
  expect(mocks.invalidate).toHaveBeenCalledWith({ queryKey: ['/api/official-campaign'] });
});
