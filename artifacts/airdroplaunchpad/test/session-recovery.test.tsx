import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import SessionRecovery from '../src/components/session-recovery';

const mocks = vi.hoisted(() => ({ signOut: vi.fn(), cancelQueries: vi.fn(), clear: vi.fn() }));
vi.mock('@/lib/app-auth', () => ({ useClerk: () => ({ signOut: mocks.signOut }) }));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ cancelQueries: mocks.cancelQueries, clear: mocks.clear }) }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.cancelQueries.mockResolvedValue(undefined);
  mocks.signOut.mockResolvedValue(undefined);
});

test('clears cached account data and signs out through Clerk before reopening the selected panel login', async () => {
  render(<SessionRecovery signInPath="/site/sign-in?panel=project_desk" details="Sign in required. Code: AUTHENTICATION_REQUIRED" />);
  fireEvent.click(screen.getByTestId('button-refresh-sign-in'));
  await waitFor(() => expect(mocks.signOut).toHaveBeenCalledWith({ redirectUrl: '/site/sign-in?panel=project_desk' }));
  expect(mocks.cancelQueries).toHaveBeenCalledOnce();
  expect(mocks.clear).toHaveBeenCalledOnce();
  expect(mocks.clear.mock.invocationCallOrder[0]).toBeLessThan(mocks.signOut.mock.invocationCallOrder[0]!);
  expect(screen.getByTestId('link-standalone-sign-in')).toHaveAttribute('href', '/site/sign-in?panel=project_desk');
  expect(screen.getByTestId('link-standalone-sign-in')).toHaveAttribute('target', '_blank');
  expect(screen.getByTestId('details-session-recovery')).toHaveTextContent('AUTHENTICATION_REQUIRED');
});

test('blocks repeated clicks while reset is pending and never grants panel access', async () => {
  let resolve: (() => void) | undefined;
  mocks.signOut.mockImplementation(() => new Promise<void>((done) => { resolve = done; }));
  render(<SessionRecovery signInPath="/sign-in?panel=admin" details="Session rejected" />);
  fireEvent.click(screen.getByTestId('button-refresh-sign-in'));
  await waitFor(() => expect(mocks.signOut).toHaveBeenCalledOnce());
  expect(screen.getByTestId('button-refresh-sign-in')).toBeDisabled();
  fireEvent.click(screen.getByTestId('button-refresh-sign-in'));
  expect(mocks.signOut).toHaveBeenCalledOnce();
  expect(screen.queryByTestId('section-panel-admin')).not.toBeInTheDocument();
  await act(async () => resolve?.());
});

test('a failed reset has visible feedback and remains retryable', async () => {
  mocks.signOut.mockRejectedValueOnce(new Error('Sign-out service unavailable'));
  render(<SessionRecovery signInPath="/sign-in?panel=user" details="Session rejected" />);
  fireEvent.click(screen.getByTestId('button-refresh-sign-in'));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('session could not be reset'));
  expect(screen.getByTestId('button-refresh-sign-in')).toBeEnabled();
  expect(screen.getByTestId('link-standalone-sign-in')).toBeInTheDocument();
  expect(screen.getByTestId('details-session-recovery')).toHaveTextContent('Sign-out service unavailable');
});

test('permission denials identify the current account and let it switch without granting access', async () => {
  render(<SessionRecovery reason="permission" panelLabel="Admin Panel" signedInEmail="signed-in@example.com" signInPath="/site/sign-in?panel=admin" details="PANEL_ACCESS_DENIED"><a href="/login">Return to panel choices</a></SessionRecovery>);
  expect(screen.getByTestId('section-access-denied')).toBeInTheDocument();
  expect(screen.getByTestId('text-signed-in-email')).toHaveTextContent('signed-in@example.com');
  expect(screen.getByTestId('text-access-denied')).toHaveTextContent('does not have permission to open the Admin Panel');
  expect(screen.queryByTestId('section-session-recovery')).not.toBeInTheDocument();
  expect(screen.queryByTestId('button-refresh-sign-in')).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Return to panel choices' })).toHaveAttribute('href', '/login');
  fireEvent.click(screen.getByTestId('button-switch-account'));
  await waitFor(() => expect(mocks.signOut).toHaveBeenCalledWith({ redirectUrl: '/site/sign-in?panel=admin' }));
  expect(mocks.clear).toHaveBeenCalledOnce();
});

test('a missing provider email never substitutes the configured owner identity', () => {
  render(<SessionRecovery reason="permission" panelLabel="Admin Panel" signInPath="/sign-in?panel=admin" details="PANEL_ACCESS_DENIED" />);
  expect(screen.queryByTestId('text-signed-in-email')).not.toBeInTheDocument();
  expect(screen.getByText('The signed-in email is not available yet. You can still switch accounts.')).toBeInTheDocument();
  expect(screen.getByTestId('button-switch-account')).toBeEnabled();
});
