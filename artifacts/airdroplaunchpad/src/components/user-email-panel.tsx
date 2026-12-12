import { useQueryClient } from '@tanstack/react-query';
import {
  getGetAccountProfileQueryKey,
  getGetReferralDashboardQueryKey,
  getListMyNotificationsQueryKey,
  useGetAccountProfile,
  useListMyNotifications,
  useMarkNotificationRead,
  useStartTelegramHandleUpdate,
  useSyncTelegramHandleUpdate,
  useUpdateEmailPreferences,
} from '@workspace/api-client-react';
import {
  Bell,
  Check,
  CheckCheck,
  Copy,
  ExternalLink,
  History,
  LoaderCircle,
  Mail,
  RefreshCw,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { useState } from 'react';
import CampaignDashboard from '@/components/campaign-dashboard';
import WalletManagementPanel from '@/components/wallet-management-panel';
import RunningNewsBar from '@/components/running-news-bar';
import ReferralDashboard from '@/components/referral-dashboard';
import { safeErrorDetails } from '@/lib/error-feedback';

function dateLabel(value: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(value));
}

function handleSourceLabel(source: 'telegram_verification' | 'user_profile_update' | 'admin_correction') {
  if (source === 'admin_correction') return 'Admin correction';
  if (source === 'user_profile_update') return 'Profile update';
  return 'Telegram verification';
}

export default function UserEmailPanel({ campaignId }: { campaignId?: string } = {}) {
  const client = useQueryClient();
  const profile = useGetAccountProfile({ query: { enabled: !campaignId, queryKey: getGetAccountProfileQueryKey() } });
  const inbox = useListMyNotifications({ query: { enabled: !campaignId, queryKey: getListMyNotificationsQueryKey(), refetchInterval: 15000 } });
  const preference = useUpdateEmailPreferences();
  const markRead = useMarkNotificationRead();
  const startTelegramUpdate = useStartTelegramHandleUpdate();
  const syncTelegramUpdate = useSyncTelegramHandleUpdate();

  const [notice, setNotice] = useState('');
  const [readError, setReadError] = useState('');
  const [readNotice, setReadNotice] = useState('');
  const [copiedReadError, setCopiedReadError] = useState(false);
  const [telegramDeepLink, setTelegramDeepLink] = useState<string | null>(null);
  const [telegramExpiresAt, setTelegramExpiresAt] = useState<string | null>(null);
  const [telegramNotice, setTelegramNotice] = useState('');
  const [telegramError, setTelegramError] = useState('');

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

  const handleStartTelegramUpdate = () => {
    setTelegramNotice('');
    setTelegramError('');
    startTelegramUpdate.mutate(undefined, {
      onSuccess: (result) => {
        setTelegramDeepLink(result.botDeepLink);
        setTelegramExpiresAt(result.expiresAt);
        setTelegramNotice('Open the Telegram Bot link below and tap Start to verify your updated Telegram handle.');
      },
      onError: (error) => {
        setTelegramError(safeErrorDetails(error));
      },
    });
  };

  const handleSyncTelegramUpdate = () => {
    setTelegramNotice('');
    setTelegramError('');
    syncTelegramUpdate.mutate(undefined, {
      onSuccess: async (updated) => {
        client.setQueryData(getGetAccountProfileQueryKey(), updated);
        await client.invalidateQueries({ queryKey: getGetReferralDashboardQueryKey() });
        setTelegramDeepLink(null);
        setTelegramNotice(
          updated.telegramUsername
            ? `Telegram identity synced: @${updated.telegramUsername}. Your sponsor and referral network remain unchanged.`
            : 'Telegram identity checked. No username is currently set on your Telegram account.',
        );
      },
      onError: (error) => {
        setTelegramError(safeErrorDetails(error));
      },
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
              <h2 className="font-display mt-1 text-xl font-bold">Your account &amp; Telegram identity</h2>
            </div>
          </div>
          {profile.data && <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800"><Check className="h-3.5 w-3.5" /> Verified</span>}
        </div>
        {profile.isLoading ? <div className="space-y-3 p-6" role="status"><div className="skeleton h-4 w-2/5 rounded" /><div className="skeleton h-4 w-3/5 rounded" /></div> :
          profile.isError ? <div className="p-6 text-sm text-destructive">Account details are unavailable. <button className="font-semibold underline" onClick={() => profile.refetch()}>Try again</button></div> :
          profile.data && <div className="grid gap-5 p-5 sm:grid-cols-2 sm:p-6">
            <div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Registered email</p><p className="mt-1 break-all text-sm font-semibold">{profile.data.email}</p></div>
            <div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Email verified</p><p className="mt-1 text-sm font-semibold">{dateLabel(profile.data.emailVerifiedAt)}</p></div>

            <div className="sm:col-span-2 rounded-xl border border-border/80 bg-background/60 p-4 space-y-3" data-testid="section-profile-telegram-identity">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Telegram Username (Platform Identity)</p>
                  <p className="mt-1 font-mono text-sm font-bold text-foreground" data-testid="text-profile-telegram-username">
                    {profile.data.telegramUsername ? `@${profile.data.telegramUsername}` : 'Not linked'}
                  </p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    Status: <strong className="uppercase">{profile.data.telegramVerificationStatus}</strong>
                    {profile.data.telegramUserId ? ` · Telegram ID ${profile.data.telegramUserId}` : ''}
                    {profile.data.telegramVerifiedAt ? ` · Verified ${dateLabel(profile.data.telegramVerifiedAt)}` : ''}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleSyncTelegramUpdate}
                    disabled={syncTelegramUpdate.isPending}
                    data-testid="button-sync-telegram-handle"
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-semibold hover:bg-secondary disabled:opacity-50"
                  >
                    {syncTelegramUpdate.isPending ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5 text-primary" />}
                    Sync updated handle
                  </button>
                  <button
                    type="button"
                    onClick={handleStartTelegramUpdate}
                    disabled={startTelegramUpdate.isPending || !profile.data.telegramBotReadiness.readyForLiveVerification}
                    data-testid="button-start-telegram-handle-update"
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {startTelegramUpdate.isPending ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                    Update via Telegram Bot
                  </button>
                </div>
              </div>

              <p className="text-[11px] leading-5 text-muted-foreground">
                Updating your verified Telegram handle updates your visible username and referral link while keeping your permanent internal account, original sponsor, referral network, and rewards intact.
              </p>

              {!profile.data.telegramBotReadiness.readyForLiveVerification && (
                <p className="text-[11px] text-amber-800">
                  Live Telegram Bot re-verification is awaiting Admin bot configuration.
                </p>
              )}

              {telegramDeepLink && (
                <div className="flex flex-wrap items-center gap-3 rounded-lg border border-primary/25 bg-primary/[.04] p-3" data-testid="panel-telegram-update-link">
                  <a
                    href={telegramDeepLink}
                    target="_blank"
                    rel="noreferrer"
                    data-testid="link-telegram-handle-update-bot"
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Open Telegram Bot &amp; Verify
                  </a>
                  <button
                    type="button"
                    onClick={handleSyncTelegramUpdate}
                    disabled={syncTelegramUpdate.isPending}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-semibold hover:bg-secondary"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Refresh after verifying
                  </button>
                  {telegramExpiresAt && (
                    <span className="text-[11px] text-muted-foreground">Link expires {dateLabel(telegramExpiresAt)}</span>
                  )}
                </div>
              )}

              {telegramNotice && <p role="status" className="text-xs font-medium text-primary" data-testid="status-telegram-handle-update">{telegramNotice}</p>}
              {telegramError && <p role="alert" className="text-xs text-destructive" data-testid="alert-telegram-handle-update">{telegramError}</p>}

              {profile.data.telegramHandleHistory.length > 0 && (
                <div className="border-t border-border/70 pt-3" data-testid="list-profile-telegram-handle-history">
                  <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    <History className="h-3.5 w-3.5" />
                    Telegram handle history ({profile.data.telegramHandleHistory.length})
                  </p>
                  <ul className="mt-2 space-y-1.5 text-xs">
                    {profile.data.telegramHandleHistory.map((entry) => (
                      <li key={entry.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 bg-card px-3 py-1.5">
                        <span className="font-mono font-semibold">
                          @{entry.telegramUsername}
                          {!entry.activeUntil && <span className="ml-2 rounded-full bg-emerald-50 px-2 py-0.5 font-sans text-[10px] text-emerald-800">Current</span>}
                        </span>
                        <span className="text-[11px] text-muted-foreground">
                          {handleSourceLabel(entry.changeSource)} · {dateLabel(entry.activeFrom)}
                          {entry.activeUntil ? ` – ${dateLabel(entry.activeUntil)}` : ''}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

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
