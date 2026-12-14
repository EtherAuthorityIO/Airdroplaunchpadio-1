import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, FlaskConical, History, KeyRound, Save, ShieldAlert, ShieldCheck } from 'lucide-react';
import {
  getGetAdminBrowserPushAnalyticsQueryKey,
  getGetAdminBrowserPushSettingsQueryKey,
  useInitializeAdminBrowserPush,
  useTestAdminBrowserPushConfiguration,
  useUpdateAdminBrowserPushSettings,
} from '@workspace/api-client-react';
import type { BrowserPushSettings } from '@workspace/api-client-react';
import { safeErrorDetails } from '@/lib/error-feedback';
import { ConfirmDialog, pushDate, PushErrorPanel } from './push-shared';

const ACTION_LABELS: Record<string, string> = {
  browser_push_initialized: 'VAPID keys initialized',
  browser_push_enabled: 'Browser Push activated',
  browser_push_disabled: 'Browser Push deactivated',
  browser_push_settings_updated: 'Settings updated',
  browser_push_tested: 'Configuration test passed',
};

export default function PushSettings({ settings, loading, error, onRetry }: { settings: BrowserPushSettings | undefined; loading: boolean; error: unknown; onRetry: () => unknown }) {
  const client = useQueryClient();
  const init = useInitializeAdminBrowserPush();
  const update = useUpdateAdminBrowserPushSettings();
  const runTest = useTestAdminBrowserPushConfiguration();
  const [draft, setDraft] = useState<{ enabled: boolean; contactSubject: string; ttlSeconds: string } | null>(null);
  const [confirmInit, setConfirmInit] = useState(false);
  const [notice, setNotice] = useState('');
  const [fail, setFail] = useState<{ title: string; detail: string } | null>(null);
  const [fieldError, setFieldError] = useState('');

  if (loading) return <div role="status" aria-label="Loading settings" className="space-y-3 p-6"><div className="skeleton h-12 rounded-lg" /><div className="skeleton h-24 rounded-lg" /></div>;
  if (error || !settings) return <div className="p-6"><PushErrorPanel title="Browser push settings could not load." detail={safeErrorDetails(error)} onRetry={onRetry} testId="error-push-settings" /></div>;

  const form = draft ?? { enabled: settings.enabled, contactSubject: settings.contactSubject, ttlSeconds: String(settings.ttlSeconds) };
  const dirty = !!draft && (draft.enabled !== settings.enabled || draft.contactSubject !== settings.contactSubject || draft.ttlSeconds !== String(settings.ttlSeconds));

  const syncSettings = (next: BrowserPushSettings) => {
    client.setQueryData(getGetAdminBrowserPushSettingsQueryKey(), next);
    void client.invalidateQueries({ queryKey: getGetAdminBrowserPushAnalyticsQueryKey() });
  };

  const runInit = () => init.mutate(undefined, {
    onSuccess: (next) => { setConfirmInit(false); syncSettings(next); setFail(null); setNotice('Keys generated on the server. Run the configuration test, then enable sending.'); },
    onError: (e) => { setConfirmInit(false); setFail({ title: 'Initialization failed.', detail: safeErrorDetails(e) }); },
  });

  const handleTest = () => {
    setFail(null); setNotice('');
    runTest.mutate(undefined, {
      onSuccess: (result) => {
        void client.invalidateQueries({ queryKey: getGetAdminBrowserPushSettingsQueryKey() });
        if (result.ok) setNotice(result.message);
        else setFail({ title: 'Configuration test failed.', detail: result.message });
      },
      onError: (e) => setFail({ title: 'Configuration test failed.', detail: safeErrorDetails(e) }),
    });
  };

  const save = (event: React.FormEvent) => {
    event.preventDefault();
    setFieldError(''); setNotice(''); setFail(null);
    const ttl = Number(form.ttlSeconds);
    const subject = form.contactSubject.trim();
    if (!/^(mailto:|https:\/\/)/i.test(subject)) { setFieldError('Contact subject must start with mailto: or https://.'); return; }
    if (!Number.isInteger(ttl) || ttl < 60 || ttl > 2419200) { setFieldError('Time to live must be a whole number of seconds between 60 and 2,419,200 (28 days).'); return; }
    update.mutate({ data: { enabled: form.enabled, contactSubject: subject, ttlSeconds: ttl } }, {
      onSuccess: (next) => { syncSettings(next); setDraft(null); setNotice(next.enabled ? 'Browser Push activated and settings saved.' : 'Settings saved. Browser Push is currently deactivated.'); },
      onError: (e) => setFail({ title: 'Settings were not saved. Your edits remain.', detail: safeErrorDetails(e) }),
    });
  };

  const vapidReady = settings.vapidStatus === 'ready';

  return <div className="blog-panel-in grid gap-6 p-5 sm:p-6 lg:grid-cols-[minmax(0,1fr)_320px]" data-testid="section-push-settings">
    <div className="space-y-5">
      {fail && <PushErrorPanel title={fail.title} detail={fail.detail} onDismiss={() => setFail(null)} />}
      {notice && <p role="status" className="rounded-xl border border-primary/20 bg-primary/[.05] p-3 text-xs text-primary" data-testid="status-push-settings">{notice}</p>}

      <div className="grid gap-3 sm:grid-cols-3" data-testid="push-config-checks">
        <div className="rounded-xl border border-border p-3.5">
          <p className="font-mono text-[9px] uppercase tracking-wide text-muted-foreground">VAPID Keys</p>
          <p className="mt-1.5 flex items-center gap-1.5 text-xs font-bold">
            {vapidReady ? <CheckCircle2 className="h-4 w-4 text-emerald-700" /> : <ShieldAlert className="h-4 w-4 text-amber-700" />}
            {settings.vapidStatus === 'ready' ? 'Verified' : settings.vapidStatus === 'decryption_error' ? 'Secret mismatch' : 'Not initialized'}
          </p>
        </div>
        <div className="rounded-xl border border-border p-3.5">
          <p className="font-mono text-[9px] uppercase tracking-wide text-muted-foreground">Service Worker</p>
          <p className="mt-1.5 flex items-center gap-1.5 text-xs font-bold"><CheckCircle2 className="h-4 w-4 text-emerald-700" />{settings.serviceWorkerPath}</p>
        </div>
        <div className="rounded-xl border border-border p-3.5">
          <p className="font-mono text-[9px] uppercase tracking-wide text-muted-foreground">Backend Push Service</p>
          <p className="mt-1.5 flex items-center gap-1.5 text-xs font-bold capitalize"><CheckCircle2 className="h-4 w-4 text-emerald-700" />{settings.backendWorkerStatus}</p>
        </div>
      </div>

      {!settings.configured ? <div className="rounded-2xl border border-dashed border-primary/40 p-6">
        <span className="grid h-12 w-12 place-items-center rounded-xl bg-[#ced14e]/30 text-[#17302f]"><KeyRound className="h-5 w-5" /></span>
        <h4 className="font-display mt-4 text-lg font-bold">Browser push is not configured</h4>
        <p className="mt-1 max-w-lg text-xs leading-5 text-muted-foreground">Initialization generates a VAPID key pair on the server. The private key is encrypted server-side and is never returned to this browser. Activation stays off until you explicitly enable it.</p>
        <button type="button" onClick={() => setConfirmInit(true)} disabled={init.isPending} className="blog-btn-primary mt-4" data-testid="button-push-initialize"><KeyRound className="h-4 w-4" />{init.isPending ? 'Generating…' : 'Initialize keys'}</button>
      </div> : <form onSubmit={save} className="space-y-4" noValidate>
        <label className="flex items-start gap-3 rounded-xl border border-border p-4">
          <input type="checkbox" className="mt-1" checked={form.enabled} disabled={!vapidReady} onChange={(e) => setDraft({ ...form, enabled: e.target.checked })} data-testid="checkbox-push-enabled" />
          <span><span className="block text-sm font-bold">Browser Push enabled globally</span><span className="text-[11px] text-muted-foreground">When off, the public Enable Notifications button stays disabled without showing internal setup messages, and existing subscriptions &amp; history are preserved.</span></span>
        </label>
        <label className="block text-xs font-semibold text-muted-foreground">Contact subject
          <input className="blog-input mt-1.5" maxLength={250} value={form.contactSubject} onChange={(e) => setDraft({ ...form, contactSubject: e.target.value })} placeholder="mailto:ops@yourdomain.example or https://…" data-testid="input-push-contact" />
          <span className="mt-1 block text-[10px] font-normal">Shared with push providers so they can reach operators about abuse. mailto: or https:// only.</span>
        </label>
        <label className="block text-xs font-semibold text-muted-foreground">Time to live (seconds)
          <input className="blog-input mt-1.5 max-w-xs" inputMode="numeric" value={form.ttlSeconds} onChange={(e) => setDraft({ ...form, ttlSeconds: e.target.value })} data-testid="input-push-ttl" />
          <span className="mt-1 block text-[10px] font-normal">60 to 2,419,200. How long providers hold a message for offline devices.</span>
        </label>
        {fieldError && <p role="alert" className="text-xs font-semibold text-destructive">{fieldError}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={!dirty || update.isPending} className="blog-btn-primary" data-testid="button-push-settings-save"><Save className="h-4 w-4" />{update.isPending ? 'Saving…' : 'Save settings'}</button>
          <button type="button" onClick={handleTest} disabled={runTest.isPending} className="blog-btn" data-testid="button-push-test"><FlaskConical className="h-4 w-4" />{runTest.isPending ? 'Testing…' : 'Test configuration'}</button>
          {dirty && <button type="button" className="blog-btn" onClick={() => { setDraft(null); setFieldError(''); }}>Discard</button>}
        </div>
      </form>}

      <section className="rounded-xl border border-border p-4" data-testid="section-push-activation-history">
        <p className="flex items-center gap-1.5 text-xs font-bold"><History className="h-3.5 w-3.5 text-primary" />Activation &amp; configuration history</p>
        {!settings.activationHistory?.length ? <p className="mt-2 text-xs text-muted-foreground">No configuration changes recorded yet.</p> : (
          <ul className="mt-3 divide-y divide-border/70 text-xs">
            {settings.activationHistory.map((item) => <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="font-medium">{ACTION_LABELS[item.action] ?? item.action}</span>
              <span className="font-mono text-[10px] text-muted-foreground">{pushDate(item.createdAt)}</span>
            </li>)}
          </ul>
        )}
      </section>
    </div>

    <aside className="space-y-4 rounded-2xl bg-[#17302f] p-5 text-[#eef3e4]">
      <p className="font-mono text-[9px] uppercase tracking-[.18em] text-[#d9dc7a]">Key &amp; Test Status</p>
      <p className="flex items-center gap-2 text-sm font-bold"><ShieldCheck className="h-4 w-4 text-[#ced14e]" />{settings.configured ? 'Configured' : 'Not configured'} · {settings.enabled ? 'Enabled' : 'Disabled'}</p>
      <div><p className="text-[10px] text-[#c9dbd5]">Public key (safe to share)</p><code className="mt-1 block select-all break-all font-mono text-[10px] leading-4 text-[#eef3e4]">{settings.publicKey ?? '—'}</code></div>
      <div className="rounded-xl border border-white/10 bg-white/5 p-3 text-[11px]">
        <p className="font-mono text-[9px] uppercase text-[#d9dc7a]">Last configuration test</p>
        <p className="mt-1 font-semibold capitalize">{settings.lastTestStatus ?? 'Not run yet'}</p>
        {settings.lastTestAt && <p className="mt-0.5 font-mono text-[10px] text-[#c9dbd5]">{pushDate(settings.lastTestAt)}</p>}
        {settings.lastTestMessage && <p className="mt-1.5 leading-4 text-[#c9dbd5]">{settings.lastTestMessage}</p>}
      </div>
      <p className="text-[10px] leading-4 text-[#c9dbd5]">The VAPID private key never leaves the server and is never returned in API responses or logs.</p>
    </aside>

    <ConfirmDialog open={confirmInit} title="Generate push keys?" tone="signal" confirmLabel="Generate keys" pending={init.isPending} onConfirm={runInit} onCancel={() => setConfirmInit(false)} testId="dialog-push-init">
      <p>The server will create a VAPID key pair and store the private key encrypted at rest. Sending remains disabled until you activate it.</p>
    </ConfirmDialog>
  </div>;
}
