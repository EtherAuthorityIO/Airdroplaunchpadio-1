import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import GlobalActionFeedback from '../src/components/global-action-feedback';
import { ErrorBoundary, isDynamicModuleLoadError } from '../src/components/error-boundary';
import { attemptChunkReload } from '../src/lib/chunk-recovery';

beforeEach(() => {
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
  });
});

test('global request failures show safe details and provide a working copy action', async () => {
  render(<GlobalActionFeedback />);
  act(() => window.dispatchEvent(new CustomEvent('airdrop-launchpad:action-error', {
    detail: { error: new Error('Service failed with password=private-value') },
  })));
  expect(screen.getByTestId('global-action-error')).toHaveTextContent('Action not completed');
  expect(screen.getByTestId('global-action-error')).toHaveTextContent('password=[redacted]');
  expect(screen.getByTestId('global-action-error')).not.toHaveTextContent('private-value');
  fireEvent.click(screen.getByRole('button', { name: 'Copy details' }));
  expect(await screen.findByRole('status')).toHaveTextContent('Error details copied');
  expect(navigator.clipboard.writeText).toHaveBeenCalledWith(expect.stringContaining('password=[redacted]'));
});

test('global error details remain selectable when clipboard permission is denied', async () => {
  vi.mocked(navigator.clipboard.writeText).mockRejectedValueOnce(new Error('Permission denied'));
  render(<GlobalActionFeedback />);
  act(() => window.dispatchEvent(new CustomEvent('airdrop-launchpad:action-error', {
    detail: { error: new Error('Request details') },
  })));
  fireEvent.click(screen.getByRole('button', { name: 'Copy details' }));
  expect(await screen.findByRole('status')).toHaveTextContent('Clipboard access failed');
  expect(screen.getByTestId('global-action-error')).toHaveTextContent('Request details');
});

test('native browser validation messages are collected for copying', async () => {
  render(<><GlobalActionFeedback /><input aria-label="Account email" name="email" required /></>);
  fireEvent.invalid(screen.getByLabelText('Account email'));
  expect(await screen.findByTestId('global-action-error')).toHaveTextContent('Account email:');
  expect(screen.getByRole('button', { name: 'Copy details' })).toBeInTheDocument();
});

test('a successful retry of the same request clears its global error notice', () => {
  render(<GlobalActionFeedback />);
  act(() => window.dispatchEvent(new CustomEvent('airdrop-launchpad:action-error', {
    detail: { error: new Error('Temporary failure'), key: 'query:["projects"]' },
  })));
  expect(screen.getByTestId('global-action-error')).toBeVisible();
  act(() => window.dispatchEvent(new CustomEvent('airdrop-launchpad:action-recovered', {
    detail: { key: 'query:["projects"]' },
  })));
  expect(screen.queryByTestId('global-action-error')).not.toBeInTheDocument();
});

test('query failures provide a retry action with a processing state', async () => {
  render(<GlobalActionFeedback />);
  const retry = vi.fn(async () => {
    window.dispatchEvent(new CustomEvent('airdrop-launchpad:action-recovered', { detail: { key: 'query:["profile"]' } }));
  });
  act(() => window.dispatchEvent(new CustomEvent('airdrop-launchpad:action-error', {
    detail: { error: new Error('Temporary failure'), key: 'query:["profile"]', retry },
  })));
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Retry request' }));
  });
  expect(retry).toHaveBeenCalledOnce();
  expect(screen.queryByTestId('global-action-error')).not.toBeInTheDocument();
});

test('render errors show safe details and offer retry and copy in every build', () => {
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  function CrashingComponent(): JSX.Element {
    throw new Error('Render failed with client_secret=private-value');
  }
  render(<ErrorBoundary><CrashingComponent /></ErrorBoundary>);
  expect(screen.getByTestId('global-error-boundary')).toHaveTextContent('Something went wrong');
  expect(screen.getByTestId('global-error-details')).toHaveTextContent('client_secret=[redacted]');
  expect(screen.getByTestId('global-error-details')).not.toHaveTextContent('private-value');
  expect(screen.getByTestId('button-retry-global-error')).toBeEnabled();
  expect(screen.getByTestId('button-copy-global-error')).toBeEnabled();
  consoleError.mockRestore();
});

test('failed lazy module imports offer a full reload because the rejected module is cached', () => {
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  function MissingModule(): JSX.Element {
    throw new TypeError('Failed to fetch dynamically imported module: /src/components/public-faq-answers.tsx');
  }
  render(<ErrorBoundary><MissingModule /></ErrorBoundary>);
  expect(isDynamicModuleLoadError(new TypeError('Failed to fetch dynamically imported module: /src/components/public-faq-answers.tsx'))).toBe(true);
  expect(screen.getByText(/Reloading will request a fresh copy/)).toBeInTheDocument();
  expect(screen.getByTestId('button-retry-global-error')).toHaveTextContent('Reload page');
  expect(isDynamicModuleLoadError(new Error('Unexpected render error'))).toBe(false);
  consoleError.mockRestore();
});

test('chunk reload recovery reloads once and prevents loops during the cooldown window', () => {
  const store = new Map<string, string>();
  const storage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value); },
  };
  const reload = vi.fn();

  expect(attemptChunkReload({ now: 1_000, storage, reload })).toBe(true);
  expect(reload).toHaveBeenCalledTimes(1);

  expect(attemptChunkReload({ now: 10_000, storage, reload })).toBe(false);
  expect(reload).toHaveBeenCalledTimes(1);

  expect(attemptChunkReload({ now: 35_000, storage, reload })).toBe(true);
  expect(reload).toHaveBeenCalledTimes(2);
});
