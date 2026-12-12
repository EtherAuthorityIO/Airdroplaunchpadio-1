import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import TelegramOnboardingGate from '@/components/telegram-onboarding-gate';

const mocks = vi.hoisted(() => ({
  state: null as any,
  startMutate: vi.fn(),
  checkMutate: vi.fn(),
  confirmMutate: vi.fn(),
  invalidate: vi.fn(),
  setQueryData: vi.fn(),
  refetch: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock('@/lib/app-auth', () => ({
  useClerk: () => ({ signOut: mocks.signOut }),
}));

vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: mocks.invalidate, setQueryData: mocks.setQueryData }),
}));

vi.mock('@workspace/api-client-react', () => ({
  getGetAccountOnboardingStateQueryKey: () => ['/api/account/onboarding'],
  getGetReferralDashboardQueryKey: () => ['/api/account/referrals'],
  useGetAccountOnboardingState: () => ({ data: mocks.state, isLoading: false, isError: false, refetch: mocks.refetch }),
  useStartTelegramOnboardingVerification: () => ({ mutate: mocks.startMutate, isPending: false }),
  useCheckTelegramOnboardingVerification: () => ({ mutate: mocks.checkMutate, isPending: false }),
  useConfirmAccountOnboarding: () => ({ mutate: mocks.confirmMutate, isPending: false }),
}));

const requiredState = {
  gateStatus: 'required',
  onboardingRequired: true,
  onboardingEnabled: true,
  telegramVerificationRequired: true,
  accountConfirmationRequired: true,
  userId: 'user_test_123',
  email: 'member@example.test',
  officialGroupTitle: 'Airdrop Launchpad Official Telegram Group',
  officialGroupUrl: 'https://t.me/airdropLaunchpad',
  botUsername: 'AirdropLaunchpadVerifyBot',
  welcomeHeadline: 'Welcome to Airdrop Launchpad!',
  welcomeMessage: 'Verify your Telegram account to activate your referral link.',
  instructions: 'Join the group, verify with the bot, and confirm your account.',
  telegramVerificationStatus: 'unverified',
  telegramUserId: null,
  telegramUsername: null,
  telegramVerifiedAt: null,
  telegramMembershipStatus: null,
  accountConfirmedAt: null,
  referralLinkActivatedAt: null,
  onboardingCompletedAt: null,
  grandfatheredAt: null,
  referralCode: null,
  lastFailureReason: null,
  officialTelegramTaskVerified: false,
  botReadiness: {
    botTokenConfigured: true,
    webhookSecretConfigured: true,
    webhookUrlConfigured: true,
    officialGroupConfigured: true,
    botUsernameConfigured: true,
    readyForLiveVerification: true,
  },
};

beforeEach(() => {
  mocks.state = { ...requiredState };
  mocks.startMutate.mockReset();
  mocks.checkMutate.mockReset();
  mocks.confirmMutate.mockReset();
  mocks.invalidate.mockReset();
  mocks.setQueryData.mockReset();
  mocks.refetch.mockReset();
  mocks.signOut.mockReset();
});

test('locks dashboard content and uses the exact configured Telegram group for Join and QR', async () => {
  render(<TelegramOnboardingGate><div data-testid="full-dashboard">Private User Dashboard</div></TelegramOnboardingGate>);

  expect(screen.getByTestId('section-mandatory-telegram-onboarding')).toBeVisible();
  expect(screen.queryByTestId('full-dashboard')).not.toBeInTheDocument();
  expect(screen.getByTestId('button-onboarding-sign-out')).toBeVisible();
  expect(screen.getByTestId('link-onboarding-join-telegram')).toHaveAttribute('href', requiredState.officialGroupUrl);
  await waitFor(() => expect(screen.getByTestId('img-onboarding-group-qr')).toHaveAttribute('src', expect.stringContaining('data:image/svg+xml')));

  fireEvent.click(screen.getByTestId('button-enlarge-onboarding-qr'));
  expect(screen.getByTestId('modal-task-qr')).toBeVisible();
  expect(screen.getByTestId('text-task-qr-url')).toHaveTextContent(requiredState.officialGroupUrl);
});

test('lets a gated user sign out without exposing dashboard navigation', () => {
  render(<TelegramOnboardingGate><div data-testid="full-dashboard">Private User Dashboard</div></TelegramOnboardingGate>);
  fireEvent.click(screen.getByTestId('button-onboarding-sign-out'));
  expect(mocks.signOut).toHaveBeenCalledWith({ redirectUrl: '/' });
  expect(screen.queryByTestId('user-panel-navigation')).not.toBeInTheDocument();
});

test('starts bot verification and opens the returned deep link without unlocking the dashboard', () => {
  mocks.startMutate.mockImplementation((_variables, callbacks) => callbacks.onSuccess({
    botDeepLink: 'https://t.me/AirdropLaunchpadVerifyBot?start=opaque-token',
    expiresAt: '2026-12-09T12:15:00.000Z',
    tokenHint: 'token',
  }));
  render(<TelegramOnboardingGate><div data-testid="full-dashboard">Private User Dashboard</div></TelegramOnboardingGate>);

  fireEvent.click(screen.getByTestId('button-start-telegram-verification'));
  expect(mocks.startMutate).toHaveBeenCalled();
  expect(screen.getByTestId('link-telegram-bot-start')).toHaveAttribute('href', 'https://t.me/AirdropLaunchpadVerifyBot?start=opaque-token');
  expect(screen.queryByTestId('full-dashboard')).not.toBeInTheDocument();
});

test('requires verified Telegram and account confirmation before rendering dashboard content', () => {
  mocks.state = {
    ...requiredState,
    telegramVerificationStatus: 'verified',
    telegramUserId: '77441122',
    telegramUsername: 'verified_member',
    telegramVerifiedAt: '2026-12-09T11:00:00.000Z',
    officialTelegramTaskVerified: true,
  };
  mocks.confirmMutate.mockImplementation((_variables, callbacks) => callbacks.onSuccess({
    state: { ...mocks.state, gateStatus: 'completed', onboardingRequired: false, onboardingCompletedAt: '2026-12-09T11:05:00.000Z', referralCode: 'referral_code_123' },
    referralCode: 'referral_code_123',
  }));
  const { rerender } = render(<TelegramOnboardingGate><div data-testid="full-dashboard">Private User Dashboard</div></TelegramOnboardingGate>);

  expect(screen.getByTestId('section-confirm-account-details')).toBeVisible();
  expect(screen.getByTestId('confirm-user-id')).toHaveTextContent('user_test_123');
  expect(screen.getByTestId('confirm-user-email')).toHaveTextContent('member@example.test');
  expect(screen.getByTestId('notice-official-telegram-task-verified')).toBeVisible();
  fireEvent.click(screen.getByTestId('button-confirm-and-activate-referral'));
  expect(mocks.confirmMutate).toHaveBeenCalled();
  expect(mocks.setQueryData).toHaveBeenCalled();

  mocks.state = { ...mocks.state, gateStatus: 'completed', onboardingRequired: false };
  rerender(<TelegramOnboardingGate><div data-testid="full-dashboard">Private User Dashboard</div></TelegramOnboardingGate>);
  expect(screen.getByTestId('full-dashboard')).toBeVisible();
  expect(screen.queryByTestId('section-mandatory-telegram-onboarding')).not.toBeInTheDocument();
});
