import { getBrowserPushConfig, getBrowserPushSubscriptionStatus, registerBrowserPushSubscription, updateBrowserPushSubscription, type BrowserPushConfig } from '@workspace/api-client-react';
import { safeErrorDetails } from '@/lib/error-feedback';

type Preference = { enabled: boolean; id?: string; managementToken?: string; cleanupPending?: boolean };
type StateApi = { readPreference(): Promise<Preference>; writePreference(value: Preference): Promise<void> };
function staleDeviceCapability(error: unknown) {
  const value = error as { status?: number; data?: { error?: { code?: string } } } | null;
  return value?.status === 403 && value.data?.error?.code === 'PUSH_DEVICE_ACCESS_DENIED';
}
declare global { interface Window { AirdropPushState?: StateApi } }
let statePromise: Promise<StateApi> | null = null;
function loadState() {
  if (window.AirdropPushState) return Promise.resolve(window.AirdropPushState);
  return statePromise ??= new Promise<StateApi>((resolve, reject) => {
    const script = document.createElement('script'); script.src = '/push-state.js';
    script.onload = () => window.AirdropPushState ? resolve(window.AirdropPushState) : reject(new Error('Browser notification storage could not start.'));
    script.onerror = () => { statePromise = null; reject(new Error('Browser notification storage could not load. Retry your connection.')); };
    document.head.append(script);
  });
}
const CSS = `.alp-bpush{position:relative;left:auto;bottom:auto;z-index:1;margin:16px 24px 24px;width:max-content;max-width:calc(100vw - 48px);font-family:inherit;color:#17302f;font-size:13px;line-height:1.5}.alp-bpush *{box-sizing:border-box}.alp-bpush button,.alp-bpush a{font:inherit}.alp-bpush-toggle{display:flex;align-items:center;gap:8px;min-height:42px;padding:10px 14px;border-radius:24px;border:1px solid #b7cebf;background:#f7faf8;color:#17302f;box-shadow:0 4px 24px #17302f1c;cursor:pointer}.alp-bpush svg{width:18px;height:18px}.alp-bpush-panel{position:absolute;bottom:54px;left:0;width:340px;max-height:70vh;overflow:auto;padding:20px;border:1px solid #cadacf;border-radius:18px;background:#f7faf8;box-shadow:0 16px 50px #17302f30}.alp-bpush-panel[hidden]{display:none}.alp-bpush-panel h2{font:700 17px/1.4 inherit;margin:0 0 8px}.alp-bpush-panel p{margin:8px 0}.alp-bpush-subtle{font-size:11px;color:#536b61}.alp-bpush-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}.alp-bpush-actions button,.alp-bpush-actions a{padding:9px 12px;border-radius:9px;border:1px solid #b7cebf;cursor:pointer;text-decoration:none;background:#fff;color:#17302f}.alp-bpush-actions button[data-primary]{background:#367069;border-color:#367069;color:#fff}.alp-bpush-actions button:disabled{opacity:.5;cursor:not-allowed}.alp-bpush-error{white-space:pre-wrap;overflow-wrap:anywhere;max-height:120px;overflow:auto;color:#962b33;background:#fff0ef;border-radius:8px;padding:9px;font-size:11px}.alp-bpush button:focus-visible,.alp-bpush a:focus-visible{outline:3px solid #a8c43a;outline-offset:3px}@media(max-width:640px){.alp-bpush{margin:16px 12px 24px;max-width:calc(100vw - 24px)}.alp-bpush-toggle{padding:10px}.alp-bpush-toggle span{display:none}.alp-bpush-panel{left:0;width:min(340px,calc(100vw - 24px));max-height:calc(100dvh - 32px)}}`;

export function mountBrowserPushControl() {
  if (document.getElementById('alp-browser-push')) return () => {};
  const host = document.createElement('div'); host.id = 'alp-browser-push'; host.className = 'alp-bpush';
  host.innerHTML = `<style>${CSS}</style><button class="alp-bpush-toggle" type="button" title="Browser notifications" aria-label="Browser notifications" aria-expanded="false" aria-controls="alp-bpush-panel" data-testid="button-browser-push-preferences"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg><span>Browser alerts</span></button><section id="alp-bpush-panel" class="alp-bpush-panel" aria-label="Browser notification preferences" hidden><h2>Browser notifications</h2><p class="alp-bpush-status" role="status">Checking this browser…</p><p class="alp-bpush-subtle">Opt in to announcements sent by Airdrop Launchpad. This is separate from your dashboard bell and community activity popups.</p><pre class="alp-bpush-error" role="alert" hidden></pre><div class="alp-bpush-actions"><button type="button" data-primary data-testid="button-enable-browser-push">Enable Notifications</button><button type="button" data-testid="button-disable-browser-push">Disable on this browser</button><button type="button" data-testid="button-retry-browser-push">Refresh status</button><button type="button" data-testid="button-copy-browser-push-error" hidden>Copy error</button><a target="_blank" rel="noopener noreferrer" hidden>Open in a new tab</a><button type="button" data-testid="button-close-browser-push">Close</button></div><p class="alp-bpush-subtle">Delivery depends on your browser, device and OS notification settings. On iPhone/iPad, add this website to your Home Screen and open it there. Images are not supported by every browser.</p></section>`;
  document.body.append(host);
  const find = <T extends HTMLElement>(selector: string) => host.querySelector<T>(selector)!;
  const toggle = find<HTMLButtonElement>('.alp-bpush-toggle'), panel = find<HTMLElement>('section');
  const status = find<HTMLElement>('.alp-bpush-status'), error = find<HTMLElement>('pre');
  const enable = find<HTMLButtonElement>('[data-testid="button-enable-browser-push"]');
  const disable = find<HTMLButtonElement>('[data-testid="button-disable-browser-push"]');
  const retry = find<HTMLButtonElement>('[data-testid="button-retry-browser-push"]');
  const copy = find<HTMLButtonElement>('[data-testid="button-copy-browser-push-error"]');
  const external = find<HTMLAnchorElement>('a');
  let alive = true, busy = false, config: BrowserPushConfig | null = null, preference: Preference = { enabled: false };
  let state: StateApi | null = null, supported = false, embedded = false, permitted = false;
  const failed = (e: unknown) => { error.textContent = safeErrorDetails(e); error.hidden = false; copy.textContent = 'Copy error'; copy.hidden = false; };
  const clearError = () => { error.hidden = true; copy.hidden = true; error.textContent = ''; };
  const controls = () => {
    enable.hidden = permitted; disable.hidden = !permitted && !preference.enabled;
    enable.disabled = busy || !supported || embedded || !config?.enabled || !state || (typeof Notification !== 'undefined' && Notification.permission === 'denied');
    disable.disabled = busy || !state; retry.disabled = busy;
  };
  function features() {
    embedded = window.top !== window;
    supported = window.isSecureContext && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    external.hidden = !embedded; external.href = window.location.href;
    if (!supported) return 'This browser cannot enable push here. Use a supported browser over HTTPS. On iPhone/iPad, install this site to your Home Screen first.';
    if (embedded) return 'Open this page in a new tab to enable browser notifications. Browsers restrict permission prompts inside embedded previews.';
    if (Notification.permission === 'denied') return 'Blocked in browser settings. Open this site’s permissions, allow Notifications, then refresh status. The website cannot override this choice.';
    return null;
  }
  const refresh = async () => {
    if (busy) return;
    busy = true; clearError(); status.textContent = 'Checking this browser…'; controls();
    try {
      const featureMessage = features();
      state = await loadState(); preference = await state.readPreference();
      config = await getBrowserPushConfig();
      permitted = false;
      if (preference.id && preference.managementToken) {
        if (!preference.enabled || (supported && Notification.permission !== 'granted')) {
          try {
            await updateBrowserPushSubscription(preference.id, { managementToken: preference.managementToken, active: false });
            preference = { ...preference, enabled: false, cleanupPending: false }; await state.writePreference(preference);
          } catch { preference.cleanupPending = true; }
        } else if (supported && Notification.permission === 'granted') {
          const saved = await getBrowserPushSubscriptionStatus(preference.id, { managementToken: preference.managementToken });
          const registration = await navigator.serviceWorker.getRegistration('/');
          const subscription = await registration?.pushManager.getSubscription();
          permitted = saved.active && Boolean(subscription);
          if (registration?.active?.scriptURL.endsWith('/push-sw.js')) void registration.update().catch(() => undefined);
        }
      }
      if (!alive) return;
      status.textContent = featureMessage ?? (permitted
        ? 'Enabled on this browser. You can disable future alerts at any time.'
        : preference.cleanupPending ? 'Disabled on this browser. Server cleanup is pending; refresh when your connection returns.'
        : !config.enabled ? 'Browser alerts are currently unavailable.' : 'Not enabled on this browser. We only ask permission when you click Enable Notifications.');
    } catch (e) { if (alive) { status.textContent = 'Notification status could not be verified. No permission prompt was opened.'; failed(e); } }
    finally { busy = false; if (alive) controls(); }
  };
  const openPreferences = () => { panel.hidden = false; toggle.setAttribute('aria-expanded', 'true'); void refresh(); };
  const openPreferencesFromFooter = () => { openPreferences(); host.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' }); };
  toggle.onclick = () => { if (panel.hidden) openPreferences(); else { panel.hidden = true; toggle.setAttribute('aria-expanded', 'false'); } };
  window.addEventListener('airdrop-launchpad:open-browser-alerts', openPreferencesFromFooter);
  find<HTMLButtonElement>('[data-testid="button-close-browser-push"]').onclick = () => { panel.hidden = true; toggle.setAttribute('aria-expanded', 'false'); toggle.focus(); };
  retry.onclick = () => { void refresh(); };
  copy.onclick = async () => { try { await navigator.clipboard.writeText(error.textContent ?? ''); copy.textContent = 'Copied'; } catch { copy.textContent = 'Select and copy the error above'; } };
  enable.onclick = () => {
    if (busy || !supported || embedded || !config?.publicKey || !state) return;
    // This call MUST occur directly inside the explicit click handler, before
    // awaits that would lose Safari's transient user activation.
    const permission = Notification.permission === 'default' ? Notification.requestPermission() : Promise.resolve(Notification.permission);
    busy = true; clearError(); status.textContent = 'Waiting for permission and registering this browser…'; controls();
    void (async () => {
      let subscription: PushSubscription | null = null;
      try {
        const decision = await permission;
        if (decision !== 'granted') { permitted = false; status.textContent = decision === 'denied' ? 'Notifications were blocked. Allow them in this site’s browser permissions before trying again.' : 'Permission was not granted. Nothing was registered.'; return; }
        const registration = await navigator.serviceWorker.register('/push-sw.js', { scope: '/', updateViaCache: 'none' });
        await navigator.serviceWorker.ready;
        const existing = await registration.pushManager.getSubscription();
        if (existing) await existing.unsubscribe();
        const raw = atob(config!.publicKey!.replace(/-/g, '+').replace(/_/g, '/'));
        const key = Uint8Array.from(raw, (c) => c.charCodeAt(0));
        subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
        const json = subscription.toJSON();
        const currentDevice = { endpoint: subscription.endpoint, expirationTime: subscription.expirationTime, keys: { auth: json.keys?.auth ?? '', p256dh: json.keys?.p256dh ?? '' } };
        let saved;
        try {
          saved = await registerBrowserPushSubscription({
            subscription: currentDevice,
            ...(preference.id && preference.managementToken ? { previousSubscriptionId: preference.id, managementToken: preference.managementToken } : {}),
          });
        } catch (e) {
          if (!staleDeviceCapability(e)) throw e;
          // A lost/rotated old management capability must not strand this
          // browser. This explicit opt-in proves possession of its NEW keys.
          // The old, already-unsubscribed endpoint is cleaned on provider expiry.
          saved = await registerBrowserPushSubscription({ subscription: currentDevice });
        }
        preference = { enabled: true, id: saved.id, managementToken: saved.managementToken };
        await state!.writePreference(preference); permitted = true;
        status.textContent = 'Browser notifications enabled. Background alerts are subject to your browser and OS settings.';
      } catch (e) {
        await subscription?.unsubscribe().catch(() => undefined); permitted = false;
        status.textContent = 'Could not finish enabling notifications. No successful registration is assumed.'; failed(e);
      } finally { busy = false; if (alive) controls(); }
    })();
  };
  disable.onclick = () => {
    if (busy || !state) return;
    busy = true; clearError(); status.textContent = 'Disabling future notifications…'; controls();
    void (async () => {
      try {
        preference = { ...preference, enabled: false, cleanupPending: true };
        await state!.writePreference(preference);
        permitted = false;
        const registration = supported ? await navigator.serviceWorker.getRegistration('/') : undefined;
        let browserError: unknown;
        try { await (await registration?.pushManager.getSubscription())?.unsubscribe(); } catch (e) { browserError = e; }
        if (preference.id && preference.managementToken) await updateBrowserPushSubscription(preference.id, { managementToken: preference.managementToken, active: false });
        preference.cleanupPending = false; await state!.writePreference(preference);
        status.textContent = browserError ? 'Server delivery is disabled. Browser unsubscribe failed; the saved local opt-out also suppresses alerts.' : 'Disabled on this browser. Previously delivered notifications cannot be recalled.';
        if (browserError) failed(browserError);
      } catch (e) { status.textContent = 'The local opt-out was saved if browser storage allowed it. Server cleanup could not be confirmed; refresh to retry.'; failed(e); }
      finally { busy = false; if (alive) controls(); }
    })();
  };
  void refresh();
  return () => { alive = false; window.removeEventListener('airdrop-launchpad:open-browser-alerts', openPreferencesFromFooter); host.remove(); };
}
