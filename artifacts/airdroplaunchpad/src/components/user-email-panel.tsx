import { useQueryClient } from '@tanstack/react-query';
import { useGetAccountProfile, useListMyNotifications, useMarkNotificationRead, useUpdateEmailPreferences, getGetAccountProfileQueryKey, getListMyNotificationsQueryKey } from '@workspace/api-client-react';
import { Bell, Check, CheckCheck, Copy, LoaderCircle, Mail, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import CampaignDashboard from '@/components/campaign-dashboard';
import WalletManagementPanel from '@/components/wallet-management-panel';
import RunningNewsBar from '@/components/running-news-bar';
import ReferralDashboard from '@/components/referral-dashboard';
import { safeErrorDetails } from '@/lib/error-feedback';

function dateLabel(value: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(value));
}

export default function UserEmailPanel({ campaignId }: { campaignId?: string } = {}) {
  const client = useQueryClient();
  const profile = useGetAccountProfile({ query: { enabled: !campaignId, queryKey: getGetAccountProfileQueryKey() } });
  const inbox = useListMyNotifications({ query: { enabled: !campaignId, queryKey: getListMyNotificationsQueryKey(), refetchInterval: 15000 } });
  const preference = useUpdateEmailPreferences();
  const markRead = useMarkNotificationRead();
  const [notice, setNotice] = useState('');
  const [readError, setReadError] = useState('');
  const [readNotice, setReadNotice] = useState('');
  const [copiedReadError, setCopiedReadError] = useState(false);

  const toggleMarketing = (value: boolean) => {
    setNotice('');
    preference.mutate({ data: { marketingSubscribed: value } }, {
      onSuccess: async () => {
        await client.invalidateQueries({ queryKey: getGetAccountProfileQueryKey() });
        setNotice(value ? 'You are subscribed to project updates.' : 'Project updates are turned off.');
      },
      onError: () => setNotice('Preference could not be saved. Please try again.'),
    });
  };

  const readItem = (id: string) => {
    setReadError('');
    setReadNotice('');
    setCopiedReadError(false);
    markRead.mutate({ notificationId: id }, {
      onSuccess: async () => {
        await client.invalidateQueries({ queryKey: getListMyNotificationsQueryKey() });
        setReadNotice('Notification marked as read.');
      },
      onError: (error) => setReadError(safeErrorDetails(error)),
    });
  };
  const copyReadError = async () => {
    try {
      await navigator.clipboard.writeText(readError);
      setCopiedReadError(true);
    } catch {
      setReadError(`${readError}\nClipboard access failed. Select and copy these details manually.`);
    }
  };

  if (campaignId) return <CampaignDashboard campaignId={campaignId} />;

  return (
    <div className="mt-8 space-y-6" data-testid="section-user-email">
      <CampaignDashboard />
      <div className="mt-6"><RunningNewsBar /></div>
      <ReferralDashboard />
      <section id="user-account" className="overflow-hidden rounded-2xl border border-card-border bg-card">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border/80 p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-primary/10 text-primary"><ShieldCheck className="h-5 w-5" /></span>
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[.16em] text-muted-foreground">Account registry</p>
              <h2 className="font-display mt-1 text-xl font-bold">Your account</h2>
            </div>
          </div>
          {profile.data && <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800"><Check className="h-3.5 w-3.5" /> Verified</span>}
        </div>
        {profile.isLoading ? <div className="space-y-3 p-6" role="status"><div className="skeleton h-4 w-2/5 rounded" /><div className="skeleton h-4 w-3/5 rounded" /></div> :
          profile.isError ? <div className="p-6 text-sm text-destructive">Account details are unavailable. <button className="font-semibold underline" onClick={() => profile.refetch()}>Try again</button></div> :
          profile.data && <div className="grid gap-5 p-5 sm:grid-cols-2 sm:p-6">
            <div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Registered email</p><p className="mt-1 break-all text-sm font-semibold">{profile.data.email}</p></div>
            <div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Email verified</p><p className="mt-1 text-sm font-semibold">{dateLabel(profile.data.emailVerifiedAt)}</p></div>
            <div className="sm:col-span-2 border-t border-border/70 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div><p className="text-sm font-semibold">Project announcements</p><p className="mt-1 max-w-lg text-xs leading-5 text-muted-foreground">Optional updates about launches and opportunities. Essential account notices stay enabled.</p></div>
                <button type="button" role="switch" aria-checked={profile.data.marketingSubscribed} disabled={preference.isPending} onClick={() => toggleMarketing(!profile.data!.marketingSubscribed)} data-testid="switch-marketing-subscription" className={`relative h-7 w-12 shrink-0 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 ${profile.data.marketingSubscribed ? 'bg-primary' : 'bg-muted'}`}><span className={`absolute top-1 h-5 w-5 rounded-full bg-card shadow-sm transition-transform ${profile.data.marketingSubscribed ? 'translate-x-6' : 'translate-x-1'}`} /></button>
              </div>
              {notice && <p role="status" className={`mt-3 text-xs ${notice.includes('could not') ? 'text-destructive' : 'text-primary'}`}>{notice}</p>}
              {preference.isPending && <p role="status" className="mt-3 inline-flex items-center gap-2 text-xs text-muted-foreground"><LoaderCircle className="h-3.5 w-3.5 animate-spin" />Saving your preference…</p>}
            </div>
          </div>}
      </section>

      <div id="panel-wallet-management"><WalletManagementPanel /></div>

      <section id="user-notifications" className="scroll-mt-6 rounded-2xl border border-card-border bg-card" data-testid="section-user-notifications">
        <div className="flex items-center justify-between gap-3 border-b border-border/80 p-5 sm:p-6">
          <div className="flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-secondary text-secondary-foreground"><Bell className="h-5 w-5" /></span><div><p className="font-mono text-[10px] uppercase tracking-[.16em] text-muted-foreground">Private inbox</p><h2 className="font-display mt-1 text-xl font-bold">Your notifications</h2></div></div>
          {inbox.data && <span className="rounded-full bg-secondary px-2.5 py-1 font-mono text-xs text-secondary-foreground">{inbox.data.unreadCount} unread</span>}
        </div>
        {inbox.isLoading ? <div className="space-y-4 p-6" role="status">{[1, 2].map((item) => <div key={item} className="space-y-2"><div className="skeleton h-4 w-1/3 rounded" /><div className="skeleton h-3 w-full rounded" /></div>)}</div> :
          inbox.isError ? <div className="p-6 text-sm text-destructive">Your inbox could not load. <button className="font-semibold underline" onClick={() => inbox.refetch()}>Try again</button></div> :
          !inbox.data?.items.length ? <div className="px-6 py-10 text-center"><Mail className="mx-auto h-7 w-7 text-muted-foreground/60" /><p className="mt-3 text-sm font-semibold">Your inbox is clear</p><p className="mt-1 text-xs text-muted-foreground">Account notices and Admin announcements will appear here.</p></div> :
          <div className="divide-y divide-border/70">{inbox.data.items.map((item) => <article key={item.id} className={`px-5 py-4 sm:px-6 ${item.readAt ? '' : 'bg-primary/[.025]'}`} data-testid={`notification-${item.id}`}>
            <div className="flex items-start justify-between gap-4"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h3 className="text-sm font-semibold">{item.subject}</h3><span className="rounded-full border border-border px-2 py-0.5 font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{item.kind}</span>{!item.readAt && <span className="h-1.5 w-1.5 rounded-full bg-primary" aria-label="Unread" />}</div><p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-muted-foreground">{item.body}</p><p className="mt-2 font-mono text-[10px] text-muted-foreground">{dateLabel(item.createdAt)}</p></div>
                {!item.readAt && <button type="button" onClick={() => readItem(item.id)} disabled={markRead.isPending} aria-label={`Mark ${item.subject} as read`} data-testid={`button-mark-read-${item.id}`} className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-border px-2.5 py-2 text-xs font-semibold transition-colors hover:bg-secondary disabled:opacity-50">{markRead.isPending ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <CheckCheck className="h-3.5 w-3.5" />}<span className="hidden sm:inline">{markRead.isPending ? 'Updating…' : 'Mark read'}</span></button>}
            </div>
          </article>)}</div>}
        {(readNotice || readError) && <div role={readError ? 'alert' : 'status'} className={`flex flex-wrap items-center gap-2 border-t border-border/70 px-5 py-3 text-xs ${readError ? 'text-destructive' : 'text-primary'}`}>
          <span className={readError ? 'w-full whitespace-pre-wrap break-words' : ''}>{readError || readNotice}</span>
          {readError && <button type="button" onClick={() => void copyReadError()} className="inline-flex min-h-8 items-center gap-1 rounded-md border border-current/20 px-2 font-semibold"><Copy className="h-3 w-3" />{copiedReadError ? 'Copied' : 'Copy details'}</button>}
        </div>}
      </section>
    </div>
  );
}
