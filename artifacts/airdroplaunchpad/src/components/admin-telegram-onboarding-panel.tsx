import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { useQueryClient } from '@tanstack/react-query';
import {
  getGetAdminTelegramOnboardingSettingsQueryKey,
  getListAdminTelegramOnboardingUsersQueryKey,
  useGetAdminTelegramOnboardingSettings,
  useListAdminTelegramOnboardingUsers,
  useRegisterTelegramOnboardingWebhook,
  useRecoverAdminTelegramOnboardingUser,
  useUpdateAdminTelegramOnboardingSettings,
  type AdminTelegramOnboardingRecoveryBodyAction,
  type ListAdminTelegramOnboardingUsersStatus,
  type TelegramExistingUserPolicy,
} from '@workspace/api-client-react';
import { CheckCircle2, LoaderCircle, QrCode, RefreshCw, Save, Search, ShieldAlert, ShieldCheck, Users } from 'lucide-react';
import { safeErrorDetails } from '@/lib/error-feedback';

function dateLabel(value: string | null) {
  if (!value) return '—';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}

export default function AdminTelegramOnboardingPanel() {
  const client = useQueryClient();
  const [subTab, setSubTab] = useState<'settings' | 'users'>('settings');

  const settingsQuery = useGetAdminTelegramOnboardingSettings({
    query: { queryKey: getGetAdminTelegramOnboardingSettingsQueryKey() },
  });
  const saveSettings = useUpdateAdminTelegramOnboardingSettings();

  const [onboardingEnabled, setOnboardingEnabled] = useState(true);
  const [telegramVerificationRequired, setTelegramVerificationRequired] = useState(true);
  const [accountConfirmationRequired, setAccountConfirmationRequired] = useState(true);
  const [existingUserPolicy, setExistingUserPolicy] = useState<TelegramExistingUserPolicy>('grandfathered');
  const [officialGroupTitle, setOfficialGroupTitle] = useState('');
  const [officialGroupUrl, setOfficialGroupUrl] = useState('');
  const [officialGroupChatId, setOfficialGroupChatId] = useState('');
  const [botUsername, setBotUsername] = useState('');
  const [welcomeHeadline, setWelcomeHeadline] = useState('');
  const [welcomeMessage, setWelcomeMessage] = useState('');
  const [instructions, setInstructions] = useState('');
  const [qrPreview, setQrPreview] = useState<string | null>(null);
  const [qrNonce, setQrNonce] = useState(0);
  const [saveNotice, setSaveNotice] = useState('');
  const [saveError, setSaveError] = useState('');
  const [webhookNotice, setWebhookNotice] = useState('');
  const [webhookError, setWebhookError] = useState('');

  const [statusFilter, setStatusFilter] = useState<ListAdminTelegramOnboardingUsersStatus>('all');
  const [searchInput, setSearchInput] = useState('');
  const [page, setPage] = useState(1);
  const [recoveryTargetId, setRecoveryTargetId] = useState<string | null>(null);
  const [recoveryAction, setRecoveryAction] = useState<AdminTelegramOnboardingRecoveryBodyAction>('reset_onboarding');
  const [recoveryReason, setRecoveryReason] = useState('');
  const [recoveryNotice, setRecoveryNotice] = useState('');
  const [recoveryError, setRecoveryError] = useState('');

  const usersParams = { status: statusFilter, search: searchInput.trim() || undefined, page };
  const usersQuery = useListAdminTelegramOnboardingUsers(usersParams, {
    query: {
      enabled: subTab === 'users',
      queryKey: getListAdminTelegramOnboardingUsersQueryKey(usersParams),
    },
  });
  const recoverUser = useRecoverAdminTelegramOnboardingUser();
  const registerWebhook = useRegisterTelegramOnboardingWebhook();

  useEffect(() => {
    const data = settingsQuery.data;
    if (!data) return;
    setOnboardingEnabled(data.onboardingEnabled);
    setTelegramVerificationRequired(data.telegramVerificationRequired);
    setAccountConfirmationRequired(data.accountConfirmationRequired);
    setExistingUserPolicy(data.existingUserPolicy);
    setOfficialGroupTitle(data.officialGroupTitle);
    setOfficialGroupUrl(data.officialGroupUrl);
    setOfficialGroupChatId(data.officialGroupChatId ?? '');
    setBotUsername(data.botUsername);
    setWelcomeHeadline(data.welcomeHeadline);
    setWelcomeMessage(data.welcomeMessage);
    setInstructions(data.instructions);
  }, [settingsQuery.data]);

  useEffect(() => {
    const url = officialGroupUrl.trim();
    if (!url) {
      setQrPreview(null);
      return;
    }
    let active = true;
    void QRCode.toString(url, {
      type: 'svg',
      width: 180,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#17302f', light: '#ffffff' },
    })
      .then((svg) => {
        if (active) setQrPreview(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
      })
      .catch(() => {
        if (active) setQrPreview(null);
      });
    return () => {
      active = false;
    };
  }, [officialGroupUrl, qrNonce]);

  const handleSaveSettings = (event: React.FormEvent) => {
    event.preventDefault();
    setSaveNotice('');
    setSaveError('');
    saveSettings.mutate({
      data: {
        onboardingEnabled,
        telegramVerificationRequired,
        accountConfirmationRequired,
        existingUserPolicy,
        officialGroupTitle,
        officialGroupUrl,
        officialGroupChatId: officialGroupChatId.trim() || null,
        botUsername,
        welcomeHeadline,
        welcomeMessage,
        instructions,
      },
    }, {
      onSuccess: async (updated) => {
        client.setQueryData(getGetAdminTelegramOnboardingSettingsQueryKey(), updated);
        setSaveNotice('Community & Onboarding settings saved.');
      },
      onError: (error) => {
        setSaveError(safeErrorDetails(error));
      },
    });
  };

  const handleRunRecovery = (userId: string) => {
    setRecoveryNotice('');
    setRecoveryError('');
    recoverUser.mutate({
      userId,
      data: { action: recoveryAction, reason: recoveryReason.trim() },
    }, {
      onSuccess: async () => {
        setRecoveryNotice('Recovery action recorded in the audit log.');
        setRecoveryTargetId(null);
        setRecoveryReason('');
        await Promise.all([
          client.invalidateQueries({ queryKey: getListAdminTelegramOnboardingUsersQueryKey(usersParams) }),
          client.invalidateQueries({ queryKey: getGetAdminTelegramOnboardingSettingsQueryKey() }),
        ]);
      },
      onError: (error) => {
        setRecoveryError(safeErrorDetails(error));
      },
    });
  };

  const handleRegisterWebhook = () => {
    setWebhookNotice('');
    setWebhookError('');
    registerWebhook.mutate(undefined, {
      onSuccess: async (result) => {
        setWebhookNotice(`Telegram webhook registered: ${result.webhookUrl}`);
        await client.invalidateQueries({ queryKey: getGetAdminTelegramOnboardingSettingsQueryKey() });
      },
      onError: (error) => {
        setWebhookError(safeErrorDetails(error));
      },
    });
  };

  const readiness = settingsQuery.data?.botReadiness;
  const summary = settingsQuery.data?.summary;

  return (
    <section className="space-y-6" data-testid="section-admin-telegram-onboarding">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[.16em] text-primary">Community &amp; Onboarding</p>
          <h2 className="font-display mt-1 text-2xl font-bold">Mandatory Telegram Onboarding</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Configure the official Telegram group, bot verification readiness, existing-user migration policy, and user verification recovery.
          </p>
        </div>
        <div className="inline-flex rounded-xl border border-border bg-background p-1">
          <button
            type="button"
            onClick={() => setSubTab('settings')}
            data-testid="tab-admin-onboarding-settings"
            className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${subTab === 'settings' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}
          >
            Community &amp; Onboarding Settings
          </button>
          <button
            type="button"
            onClick={() => setSubTab('users')}
            data-testid="tab-admin-onboarding-users"
            className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${subTab === 'users' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}
          >
            User Verification Management
          </button>
        </div>
      </div>

      {summary && (
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6" data-testid="grid-onboarding-summary">
          {[
            { label: 'Total users', value: summary.totalUsers },
            { label: 'Completed', value: summary.completed },
            { label: 'Grandfathered', value: summary.grandfathered },
            { label: 'Verified (step 3)', value: summary.verifiedAwaitingConfirmation },
            { label: 'Pending / Unverified', value: summary.pending + summary.unverified },
            { label: 'Failed', value: summary.failed },
          ].map((stat) => (
            <div key={stat.label} className="rounded-xl border border-card-border bg-card p-3.5">
              <p className="text-[11px] text-muted-foreground">{stat.label}</p>
              <p className="mt-1 font-mono text-xl font-bold">{stat.value}</p>
            </div>
          ))}
        </div>
      )}

      {subTab === 'settings' && onboardingEnabled && telegramVerificationRequired && readiness && !readiness.readyForLiveVerification && (
        <div role="alert" className="rounded-xl border border-amber-300/70 bg-amber-50/70 p-4 text-xs leading-5 text-amber-950" data-testid="alert-onboarding-not-enforced">
          The User Dashboard will stay open for new users until the bot credentials, public webhook URL, official group, and bot username are ready. This prevents users from being locked out before verification can run.
        </div>
      )}

      {subTab === 'settings' ? (
        <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
          <form onSubmit={handleSaveSettings} className="space-y-5 rounded-2xl border border-card-border bg-card p-5 sm:p-6" data-testid="form-admin-onboarding-settings">
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="flex items-center justify-between gap-2 rounded-xl border border-border bg-background/60 p-3 text-xs font-semibold">
                <span>Onboarding gate enabled</span>
                <input
                  type="checkbox"
                  checked={onboardingEnabled}
                  onChange={(e) => setOnboardingEnabled(e.target.checked)}
                  data-testid="checkbox-onboarding-enabled"
                />
              </label>
              <label className="flex items-center justify-between gap-2 rounded-xl border border-border bg-background/60 p-3 text-xs font-semibold">
                <span>Require Telegram bot check</span>
                <input
                  type="checkbox"
                  checked={telegramVerificationRequired}
                  onChange={(e) => setTelegramVerificationRequired(e.target.checked)}
                  data-testid="checkbox-telegram-required"
                />
              </label>
              <label className="flex items-center justify-between gap-2 rounded-xl border border-border bg-background/60 p-3 text-xs font-semibold">
                <span>Require account confirmation</span>
                <input
                  type="checkbox"
                  checked={accountConfirmationRequired}
                  onChange={(e) => setAccountConfirmationRequired(e.target.checked)}
                  data-testid="checkbox-account-confirmation-required"
                />
              </label>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block space-y-1.5 text-xs">
                <span className="font-semibold">Existing-user migration policy</span>
                <select
                  value={existingUserPolicy}
                  onChange={(e) => setExistingUserPolicy(e.target.value as TelegramExistingUserPolicy)}
                  data-testid="select-existing-user-policy"
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs"
                >
                  <option value="grandfathered">Grandfather existing users (default)</option>
                  <option value="require_onboarding">Require onboarding for existing users</option>
                </select>
                {settingsQuery.data?.existingUserCutoffAt && (
                  <p className="text-[11px] text-muted-foreground">
                    Cutoff timestamp: {dateLabel(settingsQuery.data.existingUserCutoffAt)}
                  </p>
                )}
              </label>

              <label className="block space-y-1.5 text-xs">
                <span className="font-semibold">Verification Bot Username</span>
                <input
                  type="text"
                  value={botUsername}
                  onChange={(e) => setBotUsername(e.target.value)}
                  placeholder="AirdropLaunchpadVerifyBot"
                  data-testid="input-bot-username"
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs"
                />
              </label>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block space-y-1.5 text-xs">
                <span className="font-semibold">Official Telegram Group Title</span>
                <input
                  type="text"
                  required
                  value={officialGroupTitle}
                  onChange={(e) => setOfficialGroupTitle(e.target.value)}
                  data-testid="input-official-group-title"
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs"
                />
              </label>
              <label className="block space-y-1.5 text-xs">
                <span className="font-semibold">Official Telegram Group Chat ID</span>
                <input
                  type="text"
                  value={officialGroupChatId}
                  onChange={(e) => setOfficialGroupChatId(e.target.value)}
                  placeholder="@airdroplaunchpad or -1001234567890"
                  data-testid="input-official-group-chat-id"
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs font-mono"
                />
              </label>
            </div>

            <label className="block space-y-1.5 text-xs">
              <span className="font-semibold">Official Telegram Group URL</span>
              <input
                type="url"
                value={officialGroupUrl}
                onChange={(e) => setOfficialGroupUrl(e.target.value)}
                placeholder="https://t.me/airdroplaunchpad"
                data-testid="input-official-group-url"
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs font-mono"
              />
            </label>

            <label className="block space-y-1.5 text-xs">
              <span className="font-semibold">Welcome Headline</span>
              <input
                type="text"
                required
                value={welcomeHeadline}
                onChange={(e) => setWelcomeHeadline(e.target.value)}
                data-testid="input-welcome-headline"
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs"
              />
            </label>

            <label className="block space-y-1.5 text-xs">
              <span className="font-semibold">Welcome Message</span>
              <textarea
                rows={2}
                required
                value={welcomeMessage}
                onChange={(e) => setWelcomeMessage(e.target.value)}
                data-testid="textarea-welcome-message"
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs"
              />
            </label>

            <label className="block space-y-1.5 text-xs">
              <span className="font-semibold">Onboarding Step Instructions</span>
              <textarea
                rows={4}
                required
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                data-testid="textarea-onboarding-instructions"
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs"
              />
            </label>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="submit"
                disabled={saveSettings.isPending}
                data-testid="button-save-onboarding-settings"
                className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 py-2 text-xs font-bold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
              >
                {saveSettings.isPending ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                Save Community &amp; Onboarding Settings
              </button>
              {saveNotice && <span role="status" className="text-xs font-semibold text-emerald-700" data-testid="status-onboarding-settings-saved">{saveNotice}</span>}
              {saveError && <span role="alert" className="text-xs text-destructive" data-testid="alert-onboarding-settings-error">{saveError}</span>}
            </div>
          </form>

          <aside className="space-y-4">
            <div className="rounded-2xl border border-card-border bg-card p-5" data-testid="card-admin-bot-readiness">
              <h3 className="font-display text-base font-bold">Telegram Bot Readiness</h3>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Secrets are stored server-side only and never exposed to browsers.
              </p>
              {readiness && (
                <ul className="mt-3 space-y-2 text-xs">
                  {[
                    { label: 'TELEGRAM_BOT_TOKEN secret', ok: readiness.botTokenConfigured },
                    { label: 'TELEGRAM_WEBHOOK_SECRET', ok: readiness.webhookSecretConfigured },
                    { label: 'TELEGRAM_WEBHOOK_URL', ok: readiness.webhookUrlConfigured },
                    { label: 'Official Group URL & Chat ID', ok: readiness.officialGroupConfigured },
                    { label: 'Verification Bot Username', ok: readiness.botUsernameConfigured },
                  ].map((item) => (
                    <li key={item.label} className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-background/60 px-3 py-2">
                      <span>{item.label}</span>
                      <span className={`inline-flex items-center gap-1 font-semibold ${item.ok ? 'text-emerald-700' : 'text-amber-700'}`}>
                        {item.ok ? <CheckCircle2 className="h-3.5 w-3.5" /> : <ShieldAlert className="h-3.5 w-3.5" />}
                        {item.ok ? 'Ready' : 'Missing'}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
                Set TELEGRAM_WEBHOOK_URL to the deployed public HTTPS endpoint ending in /api/telegram/webhook. Then register it here; Telegram must be able to reach the deployed app.
              </p>
              <button
                type="button"
                onClick={handleRegisterWebhook}
                disabled={registerWebhook.isPending || !readiness?.readyForLiveVerification}
                data-testid="button-register-telegram-webhook"
                className="mt-3 inline-flex min-h-9 items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
              >
                {registerWebhook.isPending ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                Register Telegram Webhook
              </button>
              {webhookNotice && <p role="status" className="mt-2 break-all text-[11px] text-emerald-700" data-testid="status-telegram-webhook-registered">{webhookNotice}</p>}
              {webhookError && <p role="alert" className="mt-2 text-[11px] text-destructive" data-testid="alert-telegram-webhook-register">{webhookError}</p>}
            </div>

            <div className="rounded-2xl border border-card-border bg-card p-5 text-center" data-testid="card-admin-qr-preview">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold">Official Group QR Preview</h3>
                <button
                  type="button"
                  onClick={() => setQrNonce((n) => n + 1)}
                  data-testid="button-regenerate-admin-qr"
                  className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-[11px] font-semibold hover:bg-secondary"
                >
                  <RefreshCw className="h-3 w-3" /> Regenerate
                </button>
              </div>
              <div className="mx-auto mt-4 grid h-48 w-48 place-items-center rounded-xl border border-border bg-white p-2">
                {qrPreview ? (
                  <img src={qrPreview} alt="Official Telegram group QR preview" className="h-44 w-44" data-testid="img-admin-group-qr-preview" />
                ) : (
                  <p className="px-3 text-xs text-muted-foreground">Enter an Official Telegram Group URL to preview its QR code.</p>
                )}
              </div>
              <p className="mt-2 break-all font-mono text-[10px] text-muted-foreground">
                {officialGroupUrl.trim() || 'No group URL configured'}
              </p>
            </div>
          </aside>
        </div>
      ) : (
        <div className="space-y-4 rounded-2xl border border-card-border bg-card p-5 sm:p-6" data-testid="section-admin-onboarding-users">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => { setSearchInput(e.target.value); setPage(1); }}
                placeholder="Search email, user ID, Telegram username or ID…"
                data-testid="input-search-onboarding-users"
                className="w-full rounded-lg border border-border bg-background py-2 pl-9 pr-3 text-xs"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => { setStatusFilter(e.target.value as ListAdminTelegramOnboardingUsersStatus); setPage(1); }}
              data-testid="select-filter-onboarding-status"
              className="rounded-lg border border-border bg-background px-3 py-2 text-xs"
            >
              <option value="all">All statuses</option>
              <option value="completed">Completed</option>
              <option value="grandfathered">Grandfathered</option>
              <option value="verified">Telegram verified (awaiting confirm)</option>
              <option value="pending">Pending bot confirmation</option>
              <option value="unverified">Unverified</option>
              <option value="failed">Failed</option>
            </select>
          </div>

          {(recoveryNotice || recoveryError) && (
            <p role={recoveryError ? 'alert' : 'status'} className={`rounded-lg border px-3 py-2 text-xs ${recoveryError ? 'border-destructive/30 bg-destructive/5 text-destructive' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
              {recoveryError || recoveryNotice}
            </p>
          )}

          {usersQuery.isLoading ? (
            <p role="status" className="py-8 text-center text-xs text-muted-foreground">Loading user onboarding records…</p>
          ) : !usersQuery.data?.items.length ? (
            <div className="py-8 text-center text-xs text-muted-foreground">
              <Users className="mx-auto h-6 w-6 opacity-50" />
              <p className="mt-2">No users match this onboarding filter.</p>
            </div>
          ) : (
            <div className="divide-y divide-border/70 rounded-xl border border-border">
              {usersQuery.data.items.map((item) => (
                <article key={item.clerkUserId} className="p-4 space-y-3" data-testid={`admin-onboarding-user-${item.clerkUserId}`}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold">{item.email ?? item.clerkUserId}</p>
                      <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                        ID: {item.clerkUserId} · Registered {dateLabel(item.registeredAt)}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Telegram: <strong>{item.telegramUsername ? `@${item.telegramUsername}` : item.telegramUserId ? `ID ${item.telegramUserId}` : 'Not linked'}</strong>
                        {item.telegramVerifiedAt ? ` · Verified ${dateLabel(item.telegramVerifiedAt)}` : ''}
                      </p>
                      {item.lastFailureReason && (
                        <p className="mt-1 text-xs text-destructive">{item.lastFailureReason}</p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-secondary px-2.5 py-1 font-mono text-[10px] font-semibold uppercase">
                        Gate: {item.gateStatus}
                      </span>
                      <span className="rounded-full border border-border px-2.5 py-1 font-mono text-[10px] font-semibold uppercase">
                        TG: {item.telegramVerificationStatus}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setRecoveryTargetId(recoveryTargetId === item.clerkUserId ? null : item.clerkUserId);
                          setRecoveryReason('');
                          setRecoveryError('');
                          setRecoveryNotice('');
                        }}
                        data-testid={`button-open-recovery-${item.clerkUserId}`}
                        className="rounded-lg border border-border px-2.5 py-1.5 text-xs font-semibold hover:bg-secondary"
                      >
                        Recovery
                      </button>
                    </div>
                  </div>

                  {recoveryTargetId === item.clerkUserId && (
                    <div className="rounded-xl border border-primary/25 bg-background/70 p-3.5 space-y-3" data-testid={`panel-recovery-${item.clerkUserId}`}>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <select
                          value={recoveryAction}
                          onChange={(e) => setRecoveryAction(e.target.value as AdminTelegramOnboardingRecoveryBodyAction)}
                          data-testid="select-recovery-action"
                          className="rounded-lg border border-border bg-card px-3 py-2 text-xs"
                        >
                          <option value="reset_onboarding">Reset onboarding (require re-verification)</option>
                          <option value="unlink_telegram">Unlink Telegram account only</option>
                          <option value="grant_grandfather">Grant grandfathered dashboard access</option>
                        </select>
                        <input
                          type="text"
                          value={recoveryReason}
                          onChange={(e) => setRecoveryReason(e.target.value)}
                          placeholder="Audit reason (required, min 5 chars)"
                          data-testid="input-recovery-reason"
                          className="rounded-lg border border-border bg-card px-3 py-2 text-xs"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={recoverUser.isPending || recoveryReason.trim().length < 5}
                        onClick={() => handleRunRecovery(item.clerkUserId)}
                        data-testid="button-submit-recovery"
                        className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-bold text-primary-foreground disabled:opacity-50"
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        Apply Auditable Recovery
                      </button>
                    </div>
                  )}

                  {item.recentLogs.length > 0 && (
                    <details className="text-xs">
                      <summary className="cursor-pointer font-semibold text-primary">
                        Recent audit log ({item.recentLogs.length})
                      </summary>
                      <ul className="mt-2 space-y-1 font-mono text-[11px] text-muted-foreground">
                        {item.recentLogs.map((log) => (
                          <li key={log.id}>
                            [{dateLabel(log.createdAt)}] {log.action}{log.details ? ` — ${log.details}` : ''}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                </article>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
