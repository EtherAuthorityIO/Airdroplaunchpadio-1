import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { useQueryClient } from '@tanstack/react-query';
import {
  getGetAdminTelegramOnboardingSettingsQueryKey,
  getListAdminReferralAuditQueryKey,
  getListAdminTelegramOnboardingUsersQueryKey,
  useCorrectAdminUserSponsor,
  useCorrectAdminUserTelegramIdentity,
  useGetAdminTelegramOnboardingSettings,
  useListAdminReferralAudit,
  useListAdminTelegramOnboardingUsers,
  useRecoverAdminTelegramOnboardingUser,
  useRegisterTelegramOnboardingWebhook,
  useUpdateAdminTelegramOnboardingSettings,
  type AdminTelegramOnboardingRecoveryBodyAction,
  type ListAdminTelegramOnboardingUsersStatus,
  type TelegramExistingUserPolicy,
} from '@workspace/api-client-react';
import {
  CheckCircle2,
  History,
  LoaderCircle,
  RefreshCw,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  Users,
} from 'lucide-react';
import { safeErrorDetails } from '@/lib/error-feedback';

function dateLabel(value: string | null) {
  if (!value) return '—';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}

export default function AdminTelegramOnboardingPanel() {
  const client = useQueryClient();
  const [subTab, setSubTab] = useState<'settings' | 'users' | 'audit'>('settings');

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
  const [companyTelegramHandle, setCompanyTelegramHandle] = useState('');
  const [qrCodeEnabled, setQrCodeEnabled] = useState(true);
  const [defaultSponsorInput, setDefaultSponsorInput] = useState('');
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

  const [activeActionUserId, setActiveActionUserId] = useState<string | null>(null);
  const [activeActionMode, setActiveActionMode] = useState<'recovery' | 'identity' | 'sponsor'>('recovery');
  const [recoveryAction, setRecoveryAction] = useState<AdminTelegramOnboardingRecoveryBodyAction>('reset_onboarding');
  const [recoveryReason, setRecoveryReason] = useState('');
  const [identityHandle, setIdentityHandle] = useState('');
  const [identityTelegramUserId, setIdentityTelegramUserId] = useState('');
  const [identityReason, setIdentityReason] = useState('');
  const [sponsorIdentifier, setSponsorIdentifier] = useState('');
  const [sponsorReason, setSponsorReason] = useState('');
  const [userActionNotice, setUserActionNotice] = useState('');
  const [userActionError, setUserActionError] = useState('');

  const usersParams = { status: statusFilter, search: searchInput.trim() || undefined, page };
  const usersQuery = useListAdminTelegramOnboardingUsers(usersParams, {
    query: {
      enabled: subTab === 'users',
      queryKey: getListAdminTelegramOnboardingUsersQueryKey(usersParams),
    },
  });
  const auditQuery = useListAdminReferralAudit({
    query: {
      enabled: subTab === 'audit',
      queryKey: getListAdminReferralAuditQueryKey(),
    },
  });

  const recoverUser = useRecoverAdminTelegramOnboardingUser();
  const correctIdentity = useCorrectAdminUserTelegramIdentity();
  const correctSponsor = useCorrectAdminUserSponsor();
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
    setCompanyTelegramHandle(data.companyTelegramHandle ?? '');
    setQrCodeEnabled(data.qrCodeEnabled);
    setDefaultSponsorInput(data.defaultSponsorUserId ?? '');
    setWelcomeHeadline(data.welcomeHeadline);
    setWelcomeMessage(data.welcomeMessage);
    setInstructions(data.instructions);
  }, [settingsQuery.data]);

  useEffect(() => {
    const url = officialGroupUrl.trim();
    if (!url || !qrCodeEnabled) {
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
  }, [officialGroupUrl, qrCodeEnabled, qrNonce]);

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
        companyTelegramHandle,
        qrCodeEnabled,
        defaultSponsorUserId: defaultSponsorInput.trim() || null,
        welcomeHeadline,
        welcomeMessage,
        instructions,
      },
    }, {
      onSuccess: async (updated) => {
        client.setQueryData(getGetAdminTelegramOnboardingSettingsQueryKey(), updated);
        setSaveNotice('Community, Telegram & Default Sponsor settings saved.');
      },
      onError: (error) => {
        setSaveError(safeErrorDetails(error));
      },
    });
  };

  const invalidateUserViews = async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: getListAdminTelegramOnboardingUsersQueryKey(usersParams) }),
      client.invalidateQueries({ queryKey: getGetAdminTelegramOnboardingSettingsQueryKey() }),
      client.invalidateQueries({ queryKey: getListAdminReferralAuditQueryKey() }),
    ]);
  };

  const handleRunRecovery = (userId: string) => {
    setUserActionNotice('');
    setUserActionError('');
    recoverUser.mutate({
      userId,
      data: { action: recoveryAction, reason: recoveryReason.trim() },
    }, {
      onSuccess: async () => {
        setUserActionNotice('Recovery action recorded in the audit log.');
        setActiveActionUserId(null);
        setRecoveryReason('');
        await invalidateUserViews();
      },
      onError: (error) => setUserActionError(safeErrorDetails(error)),
    });
  };

  const handleCorrectIdentity = (userId: string) => {
    setUserActionNotice('');
    setUserActionError('');
    correctIdentity.mutate({
      userId,
      data: {
        telegramUsername: identityHandle.trim(),
        ...(identityTelegramUserId.trim() ? { telegramUserId: identityTelegramUserId.trim() } : {}),
        reason: identityReason.trim(),
      },
    }, {
      onSuccess: async () => {
        setUserActionNotice('Telegram identity updated and previous handle recorded in audit history.');
        setActiveActionUserId(null);
        setIdentityHandle('');
        setIdentityTelegramUserId('');
        setIdentityReason('');
        await invalidateUserViews();
      },
      onError: (error) => setUserActionError(safeErrorDetails(error)),
    });
  };

  const handleCorrectSponsor = (userId: string) => {
    setUserActionNotice('');
    setUserActionError('');
    correctSponsor.mutate({
      userId,
      data: {
        sponsorIdentifier: sponsorIdentifier.trim(),
        reason: sponsorReason.trim(),
      },
    }, {
      onSuccess: async () => {
        setUserActionNotice('Sponsor relationship updated and recorded in the referral audit log.');
        setActiveActionUserId(null);
        setSponsorIdentifier('');
        setSponsorReason('');
        await invalidateUserViews();
      },
      onError: (error) => setUserActionError(safeErrorDetails(error)),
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

  const openActionPanel = (
    userId: string,
    mode: 'recovery' | 'identity' | 'sponsor',
    prefillHandle?: string | null,
    prefillTgId?: string | null,
  ) => {
    if (activeActionUserId === userId && activeActionMode === mode) {
      setActiveActionUserId(null);
      return;
    }
    setActiveActionUserId(userId);
    setActiveActionMode(mode);
    setUserActionError('');
    setUserActionNotice('');
    setRecoveryReason('');
    setIdentityHandle(prefillHandle ?? '');
    setIdentityTelegramUserId(prefillTgId ?? '');
    setIdentityReason('');
    setSponsorIdentifier('');
    setSponsorReason('');
  };

  const readiness = settingsQuery.data?.botReadiness;
  const summary = settingsQuery.data?.summary;
  const defaultSponsor = settingsQuery.data?.defaultSponsor;

  return (
    <section className="space-y-6" data-testid="section-admin-telegram-onboarding">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[.16em] text-primary">Community, Telegram &amp; Referrals</p>
          <h2 className="font-display mt-1 text-2xl font-bold">Telegram Onboarding &amp; Referral Identity</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Configure the official Telegram group, QR code, company main handle, default sponsor account, and audited user identity &amp; sponsor corrections.
          </p>
        </div>
        <div className="inline-flex flex-wrap rounded-xl border border-border bg-background p-1">
          <button
            type="button"
            onClick={() => setSubTab('settings')}
            data-testid="tab-admin-onboarding-settings"
            className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${subTab === 'settings' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}
          >
            Settings &amp; Default Sponsor
          </button>
          <button
            type="button"
            onClick={() => setSubTab('users')}
            data-testid="tab-admin-onboarding-users"
            className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${subTab === 'users' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}
          >
            Users &amp; Referrals
          </button>
          <button
            type="button"
            onClick={() => setSubTab('audit')}
            data-testid="tab-admin-referral-audit"
            className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${subTab === 'audit' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}
          >
            Referral &amp; Identity Audit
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
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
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
              <label className="flex items-center justify-between gap-2 rounded-xl border border-border bg-background/60 p-3 text-xs font-semibold">
                <span>Show Telegram QR code</span>
                <input
                  type="checkbox"
                  checked={qrCodeEnabled}
                  onChange={(e) => setQrCodeEnabled(e.target.checked)}
                  data-testid="checkbox-qr-code-enabled"
                />
              </label>
            </div>

            <div className="rounded-xl border border-primary/20 bg-primary/[.03] p-4 space-y-3" data-testid="section-admin-default-sponsor">
              <div className="flex items-center gap-2 text-primary">
                <UserCheck className="h-4 w-4" />
                <h3 className="text-xs font-bold uppercase tracking-wide">Company Main Telegram &amp; Default Sponsor</h3>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block space-y-1.5 text-xs">
                  <span className="font-semibold">Company Main Telegram Handle</span>
                  <input
                    type="text"
                    value={companyTelegramHandle}
                    onChange={(e) => setCompanyTelegramHandle(e.target.value)}
                    placeholder="airdroplaunchpad"
                    data-testid="input-company-telegram-handle"
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs font-mono"
                  />
                </label>
                <label className="block space-y-1.5 text-xs">
                  <span className="font-semibold">Default Sponsor Account</span>
                  <input
                    type="text"
                    value={defaultSponsorInput}
                    onChange={(e) => setDefaultSponsorInput(e.target.value)}
                    placeholder="Email, @handle, referral code, or user ID"
                    data-testid="input-default-sponsor"
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs font-mono"
                  />
                </label>
              </div>
              {defaultSponsor ? (
                <p className="text-[11px] leading-5 text-muted-foreground" data-testid="text-configured-default-sponsor">
                  Active default sponsor: <strong>{defaultSponsor.telegramUsername ? `@${defaultSponsor.telegramUsername}` : (defaultSponsor.email ?? defaultSponsor.clerkUserId)}</strong>
                  {defaultSponsor.email ? ` (${defaultSponsor.email})` : ''} · Permanent Internal ID: <span className="font-mono">{defaultSponsor.internalUserId}</span>
                </p>
              ) : (
                <p className="text-[11px] text-amber-800">
                  No default sponsor is configured yet. Users who register without a referral link will not be auto-assigned a sponsor until one is saved here.
                </p>
              )}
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
                  disabled={!qrCodeEnabled}
                  data-testid="button-regenerate-admin-qr"
                  className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-[11px] font-semibold hover:bg-secondary disabled:opacity-50"
                >
                  <RefreshCw className="h-3 w-3" /> Regenerate
                </button>
              </div>
              <div className="mx-auto mt-4 grid h-48 w-48 place-items-center rounded-xl border border-border bg-white p-2">
                {!qrCodeEnabled ? (
                  <p className="px-3 text-xs text-muted-foreground">QR code display is turned off.</p>
                ) : qrPreview ? (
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
      ) : subTab === 'users' ? (
        <div className="space-y-4 rounded-2xl border border-card-border bg-card p-5 sm:p-6" data-testid="section-admin-onboarding-users">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => { setSearchInput(e.target.value); setPage(1); }}
                placeholder="Search email, internal ID, user ID, Telegram handle or ID…"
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

          {(userActionNotice || userActionError) && (
            <p role={userActionError ? 'alert' : 'status'} className={`rounded-lg border px-3 py-2 text-xs ${userActionError ? 'border-destructive/30 bg-destructive/5 text-destructive' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
              {userActionError || userActionNotice}
            </p>
          )}

          {usersQuery.isLoading ? (
            <p role="status" className="py-8 text-center text-xs text-muted-foreground">Loading user identity &amp; referral records…</p>
          ) : !usersQuery.data?.items.length ? (
            <div className="py-8 text-center text-xs text-muted-foreground">
              <Users className="mx-auto h-6 w-6 opacity-50" />
              <p className="mt-2">No users match this filter.</p>
            </div>
          ) : (
            <div className="divide-y divide-border/70 rounded-xl border border-border">
              {usersQuery.data.items.map((item) => (
                <article key={item.clerkUserId} className="p-4 space-y-3" data-testid={`admin-onboarding-user-${item.clerkUserId}`}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <p className="text-sm font-semibold">{item.email ?? item.clerkUserId}</p>
                      <p className="font-mono text-[11px] text-muted-foreground">
                        Internal ID: {item.internalUserId} · Registered {dateLabel(item.registeredAt)}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Telegram: <strong>{item.telegramUsername ? `@${item.telegramUsername}` : item.telegramUserId ? `ID ${item.telegramUserId}` : 'Not linked'}</strong>
                        {item.telegramUserId ? ` (TG ID: ${item.telegramUserId})` : ''}
                        {item.telegramVerifiedAt ? ` · Verified ${dateLabel(item.telegramVerifiedAt)}` : ''}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Sponsor:{' '}
                        <strong>
                          {item.sponsor
                            ? `${item.sponsor.telegramUsername ? `@${item.sponsor.telegramUsername}` : (item.sponsor.email ?? item.sponsor.clerkUserId)}`
                            : 'None'}
                        </strong>
                        {' · '}Direct referrals: <strong>{item.directReferralsCount}</strong>
                        {item.referralCode ? ` · Code: ${item.referralCode}` : ''}
                      </p>
                      {item.lastFailureReason && (
                        <p className="text-xs text-destructive">{item.lastFailureReason}</p>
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
                        onClick={() => openActionPanel(item.clerkUserId, 'identity', item.telegramUsername, item.telegramUserId)}
                        data-testid={`button-open-correct-identity-${item.clerkUserId}`}
                        className="rounded-lg border border-border px-2.5 py-1.5 text-xs font-semibold hover:bg-secondary"
                      >
                        Edit Telegram
                      </button>
                      <button
                        type="button"
                        onClick={() => openActionPanel(item.clerkUserId, 'sponsor')}
                        data-testid={`button-open-correct-sponsor-${item.clerkUserId}`}
                        className="rounded-lg border border-border px-2.5 py-1.5 text-xs font-semibold hover:bg-secondary"
                      >
                        Edit Sponsor
                      </button>
                      <button
                        type="button"
                        onClick={() => openActionPanel(item.clerkUserId, 'recovery')}
                        data-testid={`button-open-recovery-${item.clerkUserId}`}
                        className="rounded-lg border border-border px-2.5 py-1.5 text-xs font-semibold hover:bg-secondary"
                      >
                        Recovery
                      </button>
                    </div>
                  </div>

                  {activeActionUserId === item.clerkUserId && activeActionMode === 'identity' && (
                    <div className="rounded-xl border border-primary/25 bg-background/70 p-3.5 space-y-3" data-testid={`panel-correct-identity-${item.clerkUserId}`}>
                      <p className="text-xs font-bold">Correct Telegram Identity (Audited)</p>
                      <div className="grid gap-3 sm:grid-cols-3">
                        <input
                          type="text"
                          value={identityHandle}
                          onChange={(e) => setIdentityHandle(e.target.value)}
                          placeholder="New Telegram handle (without @)"
                          data-testid="input-correct-telegram-handle"
                          className="rounded-lg border border-border bg-card px-3 py-2 text-xs font-mono"
                        />
                        <input
                          type="text"
                          value={identityTelegramUserId}
                          onChange={(e) => setIdentityTelegramUserId(e.target.value)}
                          placeholder="Telegram User ID (optional)"
                          data-testid="input-correct-telegram-user-id"
                          className="rounded-lg border border-border bg-card px-3 py-2 text-xs font-mono"
                        />
                        <input
                          type="text"
                          value={identityReason}
                          onChange={(e) => setIdentityReason(e.target.value)}
                          placeholder="Audit reason (required, min 5 chars)"
                          data-testid="input-correct-identity-reason"
                          className="rounded-lg border border-border bg-card px-3 py-2 text-xs"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={correctIdentity.isPending || identityHandle.trim().length < 3 || identityReason.trim().length < 5}
                        onClick={() => handleCorrectIdentity(item.clerkUserId)}
                        data-testid="button-submit-correct-identity"
                        className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-bold text-primary-foreground disabled:opacity-50"
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        Save Telegram Identity Correction
                      </button>
                    </div>
                  )}

                  {activeActionUserId === item.clerkUserId && activeActionMode === 'sponsor' && (
                    <div className="rounded-xl border border-primary/25 bg-background/70 p-3.5 space-y-3" data-testid={`panel-correct-sponsor-${item.clerkUserId}`}>
                      <p className="text-xs font-bold">Correct Sponsor Relationship (Audited)</p>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <input
                          type="text"
                          value={sponsorIdentifier}
                          onChange={(e) => setSponsorIdentifier(e.target.value)}
                          placeholder="New sponsor email, @handle, referral code, or user ID"
                          data-testid="input-correct-sponsor-identifier"
                          className="rounded-lg border border-border bg-card px-3 py-2 text-xs font-mono"
                        />
                        <input
                          type="text"
                          value={sponsorReason}
                          onChange={(e) => setSponsorReason(e.target.value)}
                          placeholder="Audit reason (required, min 5 chars)"
                          data-testid="input-correct-sponsor-reason"
                          className="rounded-lg border border-border bg-card px-3 py-2 text-xs"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={correctSponsor.isPending || !sponsorIdentifier.trim() || sponsorReason.trim().length < 5}
                        onClick={() => handleCorrectSponsor(item.clerkUserId)}
                        data-testid="button-submit-correct-sponsor"
                        className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-bold text-primary-foreground disabled:opacity-50"
                      >
                        <UserCheck className="h-3.5 w-3.5" />
                        Save Sponsor Correction
                      </button>
                    </div>
                  )}

                  {activeActionUserId === item.clerkUserId && activeActionMode === 'recovery' && (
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

                  {item.handleHistory.length > 0 && (
                    <details className="text-xs">
                      <summary className="cursor-pointer font-semibold text-primary">
                        Telegram handle history ({item.handleHistory.length})
                      </summary>
                      <ul className="mt-2 space-y-1 pl-3 text-[11px] text-muted-foreground">
                        {item.handleHistory.map((h) => (
                          <li key={h.id}>
                            <span className="font-mono font-semibold text-foreground">@{h.telegramUsername}</span>
                            {' · '}{h.changeSource} · {dateLabel(h.activeFrom)}
                            {h.activeUntil ? ` – ${dateLabel(h.activeUntil)}` : ' (current)'}
                            {h.reason ? ` — ${h.reason}` : ''}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}

                  {item.recentLogs.length > 0 && (
                    <details className="text-xs">
                      <summary className="cursor-pointer font-semibold text-primary">
                        Recent audit log ({item.recentLogs.length})
                      </summary>
                      <ul className="mt-2 space-y-1 pl-3 text-[11px] text-muted-foreground">
                        {item.recentLogs.map((log) => (
                          <li key={log.id}>
                            <span className="font-mono">{dateLabel(log.createdAt)}</span> — <strong>{log.action}</strong>
                            {log.details ? `: ${log.details}` : ''}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                </article>
              ))}
            </div>
          )}

          {usersQuery.data && usersQuery.data.total > usersQuery.data.pageSize && (
            <div className="flex items-center justify-between pt-2 text-xs">
              <span className="text-muted-foreground">
                Showing page {usersQuery.data.page} of {Math.ceil(usersQuery.data.total / usersQuery.data.pageSize)} ({usersQuery.data.total} users)
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="rounded-lg border border-border px-3 py-1.5 font-semibold disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={page * usersQuery.data.pageSize >= usersQuery.data.total}
                  onClick={() => setPage((p) => p + 1)}
                  className="rounded-lg border border-border px-3 py-1.5 font-semibold disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-2" data-testid="section-admin-referral-audit">
          <div className="rounded-2xl border border-card-border bg-card p-5 space-y-3">
            <div className="flex items-center gap-2 text-primary">
              <UserCheck className="h-4 w-4" />
              <h3 className="font-display text-base font-bold">Referral Sponsor Registrations &amp; Changes</h3>
            </div>
            {auditQuery.isLoading ? (
              <p className="py-6 text-center text-xs text-muted-foreground">Loading sponsor audit logs…</p>
            ) : !auditQuery.data?.sponsorLogs.length ? (
              <p className="py-6 text-center text-xs text-muted-foreground">No sponsor assignment or correction logs recorded yet.</p>
            ) : (
              <div className="divide-y divide-border/70 rounded-xl border border-border">
                {auditQuery.data.sponsorLogs.map((log) => (
                  <article key={log.id} className="p-3 text-xs space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold">{log.referredTelegramUsername ? `@${log.referredTelegramUsername}` : (log.referredEmail ?? log.referredUserId)}</span>
                      <span className="rounded-full bg-secondary px-2 py-0.5 font-mono text-[10px] uppercase">{log.assignmentSource}</span>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      {log.previousSponsorLabel ? `${log.previousSponsorLabel} → ` : 'Assigned: '}
                      <strong>{log.newSponsorLabel ?? 'None'}</strong>
                      {log.referralCodeUsed ? ` (via ${log.referralCodeUsed})` : ''}
                    </p>
                    {log.reason && <p className="text-[11px] text-muted-foreground">{log.reason}</p>}
                    <p className="font-mono text-[10px] text-muted-foreground">{dateLabel(log.createdAt)}</p>
                  </article>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-card-border bg-card p-5 space-y-3">
            <div className="flex items-center gap-2 text-primary">
              <History className="h-4 w-4" />
              <h3 className="font-display text-base font-bold">Telegram Handle Change History</h3>
            </div>
            {auditQuery.isLoading ? (
              <p className="py-6 text-center text-xs text-muted-foreground">Loading handle history…</p>
            ) : !auditQuery.data?.handleChanges.length ? (
              <p className="py-6 text-center text-xs text-muted-foreground">No Telegram handle history entries recorded yet.</p>
            ) : (
              <div className="divide-y divide-border/70 rounded-xl border border-border">
                {auditQuery.data.handleChanges.map((entry) => (
                  <article key={entry.id} className="p-3 text-xs space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono font-bold">@{entry.telegramUsername}</span>
                      <span className="rounded-full border border-border px-2 py-0.5 font-mono text-[10px] uppercase">{entry.changeSource}</span>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      Account: {entry.email ?? entry.clerkUserId}
                      {entry.telegramUserId ? ` · TG ID ${entry.telegramUserId}` : ''}
                    </p>
                    {entry.reason && <p className="text-[11px] text-muted-foreground">{entry.reason}</p>}
                    <p className="font-mono text-[10px] text-muted-foreground">
                      Active {dateLabel(entry.activeFrom)}{entry.activeUntil ? ` – ${dateLabel(entry.activeUntil)}` : ' (current)'}
                    </p>
                  </article>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
