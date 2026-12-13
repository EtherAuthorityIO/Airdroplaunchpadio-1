import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import SignupOtpGate from '../src/components/signup-otp-gate';
import { countryOptions } from '../src/lib/country-options';

const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  verify: vi.fn(),
  sponsorLookup: {
    data: {
      found: false,
      isDefaultSponsor: false,
      referralId: null,
      telegramUsername: null,
      canonicalCode: null,
    },
    isLoading: false,
  },
}));

vi.mock('@workspace/api-client-react', () => ({
  getResolveReferralSponsorQueryKey: (params?: { ref?: string }) => ['/api/referrals/resolve', params],
  useResolveReferralSponsor: () => mocks.sponsorLookup,
  useRequestSignupEmailOtp: () => ({ mutate: mocks.request, isPending: false }),
  useVerifySignupEmailOtp: () => ({ mutate: mocks.verify, isPending: false }),
}));

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); });

function requestPreviewCode() {
  selectIndia();
  fireEvent.change(screen.getByTestId('input-signup-otp-email'), { target: { value: 'preview@example.test' } });
  fireEvent.submit(screen.getByTestId('button-request-signup-otp').closest('form')!);
}

test('ignores injected temporary codes and requires email entry plus backend confirmation', () => {
  mocks.request.mockImplementation((_variables, handlers) => handlers.onSuccess({
    message: 'sent',
    developmentOtp: { code: '654321', expiresAt: new Date(Date.now() + 600_000).toISOString() },
  }));
  const onVerified = vi.fn();
  render(<SignupOtpGate onVerified={onVerified} />);
  requestPreviewCode();
  expect(screen.queryByTestId('development-otp-code')).not.toBeInTheDocument();
  expect(screen.queryByTestId('development-otp-preview')).not.toBeInTheDocument();
  expect(screen.queryByTestId('button-use-development-otp')).not.toBeInTheDocument();
  expect(screen.getByTestId('input-signup-otp-code')).toHaveValue('');
  expect(onVerified).not.toHaveBeenCalled();
  fireEvent.change(screen.getByTestId('input-signup-otp-code'), { target: { value: '654321' } });
  fireEvent.submit(screen.getByTestId('button-verify-signup-otp').closest('form')!);
  expect(mocks.verify).toHaveBeenCalledWith({
    data: { email: 'preview@example.test', code: '654321' },
  }, expect.any(Object));
});

test('production UI does not show a preview even if the API mistakenly sends one', () => {
  vi.stubEnv('DEV', false);
  mocks.request.mockImplementation((_variables, handlers) => handlers.onSuccess({
    message: 'sent',
    developmentOtp: { code: '654321', expiresAt: new Date(Date.now() + 600_000).toISOString() },
  }));
  render(<SignupOtpGate onVerified={vi.fn()} />);
  requestPreviewCode();
  expect(screen.queryByTestId('development-otp-preview')).not.toBeInTheDocument();
});

test('enforces a resend countdown and reports a failed resend without revealing codes', () => {
  vi.useFakeTimers();
  mocks.request.mockImplementationOnce((_variables, handlers) => handlers.onSuccess({
    message: 'sent',
    resendAvailableAt: new Date(Date.now() + 60_000).toISOString(),
  })).mockImplementationOnce((_variables, handlers) => handlers.onError(new Error('Request failed')));
  render(<SignupOtpGate onVerified={vi.fn()} />);
  requestPreviewCode();
  expect(screen.getByTestId('button-resend-signup-otp')).toBeDisabled();
  expect(screen.getByTestId('button-resend-signup-otp')).toHaveTextContent('Resend in 60s');
  act(() => vi.advanceTimersByTime(61_000));
  expect(screen.getByTestId('button-resend-signup-otp')).toBeEnabled();
  fireEvent.click(screen.getByTestId('button-resend-signup-otp'));
  expect(mocks.request).toHaveBeenCalledTimes(2);
  expect(screen.getByTestId('status-signup-otp')).toHaveTextContent('We could not process');
  expect(screen.queryByTestId('development-otp-preview')).not.toBeInTheDocument();
});

function selectIndia() {
  fireEvent.change(screen.getByTestId('select-signup-country'), { target: { value: 'IN' } });
}

test('offers an international country selector and requires a selection before signup verification', () => {
  render(<SignupOtpGate onVerified={vi.fn()} />);
  expect(countryOptions.length).toBeGreaterThan(200);
  expect(screen.getByTestId('select-signup-country')).toBeVisible();
  expect(screen.getByTestId('button-request-signup-otp')).toBeDisabled();
  selectIndia();
  expect(screen.getByTestId('button-request-signup-otp')).toBeDisabled();
  fireEvent.change(screen.getByTestId('input-signup-otp-email'), { target: { value: 'member@example.com' } });
  expect(screen.getByTestId('button-request-signup-otp')).toBeEnabled();
});

test('offers Google sign-up without bypassing the email OTP option', () => {
  const beforeGoogleSignUp = vi.fn(() => true);
  render(<SignupOtpGate onVerified={vi.fn()} onBeforeGoogleSignUp={beforeGoogleSignUp} />);

  const googleButton = screen.getByTestId('button-google-signup');
  expect(googleButton).toHaveTextContent('Continue with Google');
  expect(googleButton).toBeDisabled();
  expect(screen.getByText('Choose a country before continuing with Google.')).toBeInTheDocument();
  selectIndia();
  fireEvent.change(screen.getByTestId('input-signup-otp-email'), { target: { value: 'member@example.com' } });
  expect(googleButton).toBeEnabled();
  fireEvent.click(googleButton);

  expect(beforeGoogleSignUp).toHaveBeenCalledExactlyOnceWith('IN', '', false);
  expect(mocks.request).not.toHaveBeenCalled();
  expect(screen.getByTestId('button-request-signup-otp')).toBeEnabled();
  expect(screen.queryByTestId('status-signup-otp')).not.toBeInTheDocument();
});

test('shows only a safe message after requesting a code', () => {
  let resolveRequest: ((response: { message: string }) => void) | undefined;
  mocks.request.mockImplementation((_variables, handlers) => {
    resolveRequest = handlers.onSuccess;
  });
  render(<SignupOtpGate onVerified={vi.fn()} />);

  selectIndia();
  fireEvent.change(screen.getByTestId('input-signup-otp-email'), { target: { value: 'Member@Example.com' } });
  fireEvent.submit(screen.getByTestId('button-request-signup-otp').closest('form')!);

  expect(mocks.request).toHaveBeenCalledWith({ data: { email: 'member@example.com' } }, expect.any(Object));
  act(() => resolveRequest?.({ message: 'Provider response that must not be displayed' }));
  expect(screen.getByTestId('status-signup-otp')).toHaveTextContent(
    'If this email can be used to create an account, a code will be sent shortly.',
  );
  expect(screen.getByTestId('status-signup-otp')).not.toHaveTextContent('Provider response');
  expect(screen.getByTestId('input-signup-otp-code')).toBeVisible();
});

test('does not repeat legacy messages telling people to find codes in server logs', () => {
  let resolveRequest: ((response: { message: string }) => void) | undefined;
  mocks.request.mockImplementation((_variables, handlers) => {
    resolveRequest = handlers.onSuccess;
  });
  render(<SignupOtpGate onVerified={vi.fn()} />);
  selectIndia();
  fireEvent.change(screen.getByTestId('input-signup-otp-email'), { target: { value: 'Member@Example.com' } });
  fireEvent.submit(screen.getByTestId('button-request-signup-otp').closest('form')!);
  act(() => resolveRequest?.({
    message: 'If this address can be registered, the temporary code will appear in the API Server development log.',
  }));
  expect(screen.getByTestId('status-signup-otp')).toHaveTextContent(
    'If this email can be used to create an account',
  );
  expect(screen.getByTestId('status-signup-otp')).not.toHaveTextContent('API Server');
  expect(screen.getByTestId('input-signup-otp-code')).toBeVisible();
  expect(screen.getByTestId('status-signup-otp')).not.toHaveTextContent(/[0-9]{6}/);
});

test('can recover an already signed-in account using its fixed primary email', () => {
  render(<SignupOtpGate onVerified={vi.fn()} initialEmail="member@example.com" readOnlyEmail />);

  expect(screen.getByTestId('input-signup-otp-email')).toHaveValue('member@example.com');
  expect(screen.getByTestId('input-signup-otp-email')).toHaveAttribute('readonly');
  expect(screen.queryByTestId('button-change-signup-email')).not.toBeInTheDocument();
});

test('requires six numeric digits and calls onVerified only after server verification succeeds', () => {
  let resolveRequest: ((response: { message: string }) => void) | undefined;
  mocks.request.mockImplementation((_variables, handlers) => {
    resolveRequest = handlers.onSuccess;
  });
  let resolveVerification: ((response: { email: string; verified: true }) => void) | undefined;
  mocks.verify.mockImplementation((_variables, handlers) => {
    resolveVerification = handlers.onSuccess;
  });
  const onVerified = vi.fn();
  render(<SignupOtpGate onVerified={onVerified} />);

  selectIndia();
  fireEvent.change(screen.getByTestId('input-signup-otp-email'), { target: { value: 'member@example.com' } });
  fireEvent.submit(screen.getByTestId('button-request-signup-otp').closest('form')!);
  act(() => resolveRequest?.({ message: 'sent' }));
  const codeInput = screen.getByTestId('input-signup-otp-code');
  const verifyButton = screen.getByTestId('button-verify-signup-otp');
  fireEvent.change(codeInput, { target: { value: '12345' } });
  expect(verifyButton).toBeDisabled();

  fireEvent.change(codeInput, { target: { value: '12a3456' } });
  expect(codeInput).toHaveValue('123456');
  expect(verifyButton).toBeEnabled();
  fireEvent.submit(verifyButton.closest('form')!);

  expect(mocks.verify).toHaveBeenCalledWith({
    data: { email: 'member@example.com', code: '123456' },
  }, expect.any(Object));
  expect(onVerified).not.toHaveBeenCalled();
  act(() => resolveVerification?.({ email: 'member@example.com', verified: true }));
  expect(onVerified).toHaveBeenCalledExactlyOnceWith('member@example.com', 'IN', '', false);
});

test('does not continue when the server rejects a code and hides provider error details', () => {
  let resolveRequest: ((response: { message: string }) => void) | undefined;
  mocks.request.mockImplementation((_variables, handlers) => {
    resolveRequest = handlers.onSuccess;
  });
  let rejectVerification: ((error: unknown) => void) | undefined;
  mocks.verify.mockImplementation((_variables, handlers) => {
    rejectVerification = handlers.onError;
  });
  const onVerified = vi.fn();
  render(<SignupOtpGate onVerified={onVerified} />);
  selectIndia();
  fireEvent.change(screen.getByTestId('input-signup-otp-email'), { target: { value: 'person@example.com' } });
  fireEvent.submit(screen.getByTestId('button-request-signup-otp').closest('form')!);
  act(() => resolveRequest?.({ message: 'sent' }));
  fireEvent.change(screen.getByTestId('input-signup-otp-code'), { target: { value: '000000' } });
  fireEvent.submit(screen.getByTestId('button-verify-signup-otp').closest('form')!);

  act(() => rejectVerification?.({ message: 'Account does not exist; provider internal detail' }));
  expect(onVerified).not.toHaveBeenCalled();
  expect(screen.getByTestId('status-signup-otp')).toHaveTextContent('That code could not be verified. Check it and try again.');
  expect(screen.getByTestId('status-signup-otp')).not.toHaveTextContent('Account does not exist');
  expect(screen.getByRole('button', { name: 'Copy details' })).toBeInTheDocument();
});
