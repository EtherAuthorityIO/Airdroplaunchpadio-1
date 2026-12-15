import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { mountBrowserPushControl } from '../src/components/browser-push/public-control';

const m = vi.hoisted(() => ({ config: vi.fn(), status: vi.fn(), register: vi.fn(), update: vi.fn() }));
vi.mock('@workspace/api-client-react', () => ({
  getBrowserPushConfig: m.config, getBrowserPushSubscriptionStatus: m.status,
  registerBrowserPushSubscription: m.register, updateBrowserPushSubscription: m.update,
}));
let stop: (() => void) | undefined;
let preference: { enabled: boolean; id?: string; managementToken?: string; cleanupPending?: boolean };
let requestPermission: ReturnType<typeof vi.fn>, subscribe: ReturnType<typeof vi.fn>, unsubscribe: ReturnType<typeof vi.fn>;
const enable = () => screen.getByTestId('button-enable-browser-push');
beforeEach(() => {
  vi.clearAllMocks(); preference = { enabled: false };
  m.config.mockResolvedValue({ enabled: true, configured: true, publicKey: 'B' + 'A'.repeat(86), reason: null });
  m.status.mockResolvedValue({ id: 'device', active: true, disabledReason: null });
  m.register.mockResolvedValue({ id: 'device', managementToken: 'test-capability', active: true });
  m.update.mockResolvedValue({ id: 'device', active: false, disabledReason: 'Disabled by browser' });
  requestPermission = vi.fn().mockResolvedValue('granted');
  vi.stubGlobal('Notification', { permission: 'default', requestPermission });
  vi.stubGlobal('PushManager', class {});
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
  unsubscribe = vi.fn().mockResolvedValue(true);
  const subscription = { endpoint: 'https://fcm.googleapis.com/test-device', expirationTime: null, toJSON: () => ({ keys: { auth: 'test-auth', p256dh: 'test-public-key' } }), unsubscribe };
  subscribe = vi.fn().mockResolvedValue(subscription);
  const registration = { pushManager: { subscribe, getSubscription: vi.fn().mockResolvedValue(subscription) }, active: { scriptURL: 'https://example.org/push-sw.js' }, update: vi.fn().mockResolvedValue(undefined) };
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { register: vi.fn().mockResolvedValue(registration), ready: Promise.resolve(registration), getRegistration: vi.fn().mockResolvedValue(registration) } });
  window.AirdropPushState = { readPreference: async () => preference, writePreference: async (value) => { preference = value; } };
});
afterEach(() => { stop?.(); stop = undefined; delete window.AirdropPushState; vi.unstubAllGlobals(); });
async function open() {
  stop = mountBrowserPushControl();
  fireEvent.click(screen.getByTestId('button-browser-push-preferences'));
  await waitFor(() => expect(screen.getByTestId('button-retry-browser-push')).not.toBeDisabled());
}
test('does not request permission, subscribe or register a device on page load', async () => {
  await open();
  expect(requestPermission).not.toHaveBeenCalled(); expect(subscribe).not.toHaveBeenCalled(); expect(m.register).not.toHaveBeenCalled();
  expect(enable()).toBeEnabled();
});
test('requests permission directly from Enable click, then registers and remembers this browser', async () => {
  await open(); fireEvent.click(enable());
  expect(requestPermission).toHaveBeenCalledTimes(1);
  await screen.findByText(/Browser notifications enabled/);
  expect(subscribe).toHaveBeenCalledWith(expect.objectContaining({ userVisibleOnly: true }));
  expect(preference.enabled).toBe(true); expect(preference.id).toBe('device');
  expect(m.register).toHaveBeenCalledTimes(1);
});
test('does not subscribe when a user dismisses the native permission prompt', async () => {
  requestPermission.mockResolvedValue('default'); await open(); fireEvent.click(enable());
  await screen.findByText(/Permission was not granted/);
  expect(subscribe).not.toHaveBeenCalled(); expect(m.register).not.toHaveBeenCalled();
});
test('blocked browser permission gives settings guidance without opening a new prompt', async () => {
  vi.stubGlobal('Notification', { permission: 'denied', requestPermission });
  await open(); expect(enable()).toBeDisabled();
  expect(screen.getByRole('status')).toHaveTextContent(/Blocked in browser settings/);
  expect(requestPermission).not.toHaveBeenCalled();
});
test('inactive browser push disables Enable Notifications without exposing internal Admin messages', async () => {
  m.config.mockResolvedValue({ enabled: false, configured: false, publicKey: null, reason: 'Browser push has not been initialized by Admin.' });
  await open();
  expect(enable()).toBeDisabled();
  expect(screen.getByRole('status')).toHaveTextContent('Browser alerts are currently unavailable.');
  expect(screen.getByRole('status')).not.toHaveTextContent(/Admin|initialized|configuration/i);
  expect(requestPermission).not.toHaveBeenCalled();
});
test('server opt-out still runs if browser unsubscribe fails; errors remain copyable', async () => {
  vi.stubGlobal('Notification', { permission: 'granted', requestPermission });
  preference = { enabled: true, id: 'device', managementToken: 'test-capability' };
  unsubscribe.mockRejectedValue(new Error('Browser unsubscribe failed.'));
  await open(); fireEvent.click(screen.getByTestId('button-disable-browser-push'));
  await screen.findByText(/Server delivery is disabled/);
  expect(m.update).toHaveBeenCalledWith('device', { managementToken: 'test-capability', active: false });
  expect(preference.enabled).toBe(false); expect(screen.getByTestId('button-copy-browser-push-error')).toBeVisible();
});
test('offline opt-out is stored locally and refresh retries server cleanup without re-enabling', async () => {
  vi.stubGlobal('Notification', { permission: 'granted', requestPermission });
  preference = { enabled: true, id: 'device', managementToken: 'test-capability' };
  await open(); m.update.mockRejectedValueOnce(new Error('Offline'));
  fireEvent.click(screen.getByTestId('button-disable-browser-push'));
  await screen.findByText(/Server cleanup could not be confirmed/);
  expect(preference.enabled).toBe(false); expect(preference.cleanupPending).toBe(true);
  fireEvent.click(screen.getByTestId('button-retry-browser-push'));
  await waitFor(() => expect(preference.cleanupPending).toBe(false));
  expect(m.register).not.toHaveBeenCalled(); expect(requestPermission).not.toHaveBeenCalled();
});
test('an explicit reconnect can recover a lost old device capability without a permanent access loop', async () => {
  preference = { enabled: false, id: 'old-device', managementToken: 'lost-old-capability' };
  m.register.mockRejectedValueOnce({ status: 403, data: { error: { code: 'PUSH_DEVICE_ACCESS_DENIED', message: 'Old device proof expired' } } });
  await open(); fireEvent.click(enable());
  await screen.findByText(/Browser notifications enabled/);
  expect(m.register).toHaveBeenCalledTimes(2);
  expect(m.register.mock.calls[1][0]).not.toHaveProperty('previousSubscriptionId');
  expect(preference.enabled).toBe(true);
});

test('browser-alert shortcut stays in page flow instead of covering public page content', () => {
  stop = mountBrowserPushControl();
  const css = document.querySelector('#alp-browser-push style')?.textContent ?? '';
  expect(css).toContain('.alp-bpush{position:relative;left:auto;bottom:auto;z-index:1;');
  expect(css).not.toContain('.alp-bpush{position:fixed');
});

test('footer alert link opens and scrolls to browser notification preferences', () => {
  stop = mountBrowserPushControl();
  const host = document.getElementById('alp-browser-push') as HTMLElement & { scrollIntoView: ReturnType<typeof vi.fn> };
  host.scrollIntoView = vi.fn();
  window.dispatchEvent(new Event('airdrop-launchpad:open-browser-alerts'));
  expect(screen.getByRole('region', { name: 'Browser notification preferences' })).toBeVisible();
  expect(host.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', behavior: 'smooth' });
});
