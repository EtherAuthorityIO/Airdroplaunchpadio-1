import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { KeyRound, Save, ShieldCheck } from 'lucide-react';
import { getGetAdminBrowserPushSettingsQueryKey, useInitializeAdminBrowserPush, useUpdateAdminBrowserPushSettings } from '@workspace/api-client-react';
import type { BrowserPushSettings } from '@workspace/api-client-react';
import { safeErrorDetails } from '@/lib/error-feedback';
import { ConfirmDialog, PushErrorPanel } from './push-shared';

export default function PushSettings({ settings, loading, error, onRetry }: { settings: BrowserPushSettings | undefined; loading: boolean; error: unknown; onRetry: () => unknown }) {
  const client = useQueryClient();
  const init = useInitializeAdminBrowserPush();
  const update = useUpdateAdminBrowserPushSettings();
  const [draft, setDraft] = useState<{ enabled: boolean; contactSubject: string; ttlSeconds: string } | null>(null);
  const [confirmInit, setConfirmInit] = useState(false);
  const [notice, setNotice] = useState('');
  const [fail, setFail] = useState<{ title: string; detail: string } | null>(null);
  const [fieldError, setFieldError] = useState('');

  if (loading) return <div role="status" aria-label="Loading settings" className="space-y-3 p-6"><div className="skeleton h-12 rounded-lg" /><div className="skeleton h-24 rounded-lg" /></div>;
  if (error || !settings) return <div className="p-6"><PushErrorPanel title="Browser push settings could not load." detail={safeErrorDetails(error)} onRetry={onRetry} testId="error-push-settings" /></div>;

  const form = draft ?? { enabled: settings.enabled, contactSubject: settings.contactSubject, ttlSeconds: String(settings.ttlSeconds) };
  const dirty = !!draft && (draft.enabled !== settings.enabled || draft.contactSubject !== settings.contactSubject || draft.ttlSeconds !== String(settings.ttlSeconds));

  const runInit = () => init.mutate(undefined, {
    onSuccess: (next) => { setConfirmInit(false); client.setQueryData(getGetAdminBrowserPushSettingsQueryKey(), next); setFail(null); setNotice('Keys generated on the server. Review the settings below, then enable sending.'); },
    onError: (e) => { setConfirmInit(false); setFail({ title: 'Initialization failed.', detail: safeErrorDetails(e) }); },
  });
  const save = (event: React.FormEvent) => {
    event.preventDefault();
    setFieldError(''); setNotice(''); setFail(null);
    const ttl = Number(form.ttlSeconds);
    const subject = form.contactSubject.trim();
    if (!/^(mailto:|https:\/\/)/i.test(subject)) { setFieldError('Contact subject must start with mailto: or https://.'); return; }
    if (!Number.isInteger(ttl) || ttl < 60 || ttl > 2419200) { setFieldError('Time to live must be a whole number of seconds between 60 and 2,419,200 (28 days).'); return; }
    update.mutate({ data: { enabled: form.enabled, contactSubject: subject, ttlSeconds: ttl } }, {
      onSuccess: (next) => { client.setQueryData(getGetAdminBrowserPushSettingsQueryKey(), next); setDraft(null); setNotice('Settings saved.'); },
      onError: (e) => setFail({ title: 'Settings were not saved. Your edits remain.', detail: safeErrorDetails(e) }),
    });
  };

  return <div className="blog-panel-in grid gap-6 p-5 sm:p-6 lg:grid-cols-[minmax(0,1fr)_300px]" data-testid="section-push-settings">
    <div className="space-y-4">
      {fail && <PushErrorPanel title={fail.title} detail={fail.detail} onDismiss={() => setFail(null)} />}
      {notice && <p role="status" className="rounded-xl border border-primary/20 bg-primary/[.05] p-3 text-xs text-primary" data-testid="status-push-settings">{notice}</p>}
      {!settings.configured ? <div className="rounded-2xl border border-dashed border-primary/40 p-6">
        <span className="grid h-12 w-12 place-items-center rounded-xl bg-[#ced14e]/30 text-[#17302f]"><KeyRound className="h-5 w-5" /></span>
        <h4 className="font-display mt-4 text-lg font-bold">Browser push is not configured</h4>
        <p className="mt-1 max-w-lg text-xs leading-5 text-muted-foreground">Initialization generates a VAPID key pair on the server. The private key is stored server-side and is never returned to this browser. Sending stays disabled until you enable it.</p>
        <button type="button" onClick={() => setConfirmInit(true)} disabled={init.isPending} className="blog-btn-primary mt-4" data-testid="button-push-initialize"><KeyRound className="h-4 w-4" />{init.isPending ? 'Generating…' : 'Initialize keys'}</button>
      </div> : <form onSubmit={save} className="space-y-4" noValidate>
        <label className="flex items-start gap-3 rounded-xl border border-border p-4">
          <input type="checkbox" className="mt-1" checked={form.enabled} onChange={(e) => setDraft({ ...form, enabled: e.target.checked })} data-testid="checkbox-push-enabled" />
          <span><span className="block text-sm font-bold">Sending enabled</span><span className="text-[11px] text-muted-foreground">When off, drafts can still be written and scheduled but nothing can be sent.</span></span>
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
        <div className="flex gap-2"><button type="submit" disabled={!dirty || update.isPending} className="blog-btn-primary" data-testid="button-push-settings-save"><Save className="h-4 w-4" />{update.isPending ? 'Saving…' : 'Save settings'}</button>{dirty && <button type="button" className="blog-btn" onClick={() => { setDraft(null); setFieldError(''); }}>Discard</button>}</div>
      </form>}
    </div>
    <aside className="space-y-3 rounded-2xl bg-[#17302f] p-5 text-[#eef3e4]">
      <p className="font-mono text-[9px] uppercase tracking-[.18em] text-[#d9dc7a]">Key status</p>
      <p className="flex items-center gap-2 text-sm font-bold"><ShieldCheck className="h-4 w-4 text-[#ced14e]" />{settings.configured ? 'Configured' : 'Not configured'} · {settings.enabled ? 'Enabled' : 'Disabled'}</p>
      <div><p className="text-[10px] text-[#c9dbd5]">Public key (safe to share)</p><code className="mt-1 block select-all break-all font-mono text-[10px] leading-4 text-[#eef3e4]">{settings.publicKey ?? '—'}</code></div>
      <p className="text-[10px] leading-4 text-[#c9dbd5]">The private key never leaves the server and is not displayed here.</p>
    </aside>
    <ConfirmDialog open={confirmInit} title="Generate push keys?" tone="signal" confirmLabel="Generate keys" pending={init.isPending} onConfirm={runInit} onCancel={() => setConfirmInit(false)} testId="dialog-push-init">
      <p>The server will create a key pair and keep the private key. Sending remains disabled until you turn it on.</p>
    </ConfirmDialog>
  </div>;
}
