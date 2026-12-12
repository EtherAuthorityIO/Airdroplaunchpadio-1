import { type ReactNode, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { useClerk } from '@/lib/app-auth';
import { useQueryClient } from '@tanstack/react-query';
import {
  getGetAccountOnboardingStateQueryKey,
  getGetReferralDashboardQueryKey,
  useCheckTelegramOnboardingVerification,
  useConfirmAccountOnboarding,
  useGetAccountOnboardingState,
  useStartTelegramOnboardingVerification,
} from '@workspace/api-client-react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Link2,
  LoaderCircle,
  QrCode,
  RefreshCw,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { TaskQrModal } from '@/components/task-qr-modal';
import { safeErrorDetails } from '@/lib/error-feedback';

function formatDateTime(value: string | null) {
  if (!value) return null;
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}

export default function TelegramOnboardingGate({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const { signOut } = useClerk();
  const onboarding = useGetAccountOnboardingState({
    query: {
      queryKey: getGetAccountOnboardingStateQueryKey(),
      retry: 1,
    },
  });
  const startVerify = useStartTelegramOnboardingVerification();
  const checkVerify = useCheckTelegramOnboardingVerification();
  const confirmOnboarding = useConfirmAccountOnboarding();

  const [inlineQrUrl, setInlineQrUrl] = useState<string | null>(null);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [botDeepLink, setBotDeepLink] = useState<string | null>(null);
  const [tokenExpiresAt, setTokenExpiresAt] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [signOutPending, setSignOutPending] = useState(false);

  const state = onboarding.data;

  useEffect(() => {
    const groupUrl = state?.officialGroupUrl?.trim();
    if (!groupUrl || state?.qrCodeEnabled === false) {
      setInlineQrUrl(null);
      return;
    }
    let active = true;
    void QRCode.toString(groupUrl, {
      type: 'svg',
      width: 180,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#17302f', light: '#ffffff' },
    })
      .then((svg) => {
        if (active) setInlineQrUrl(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
      })
      .catch(() => {
        if (active) setInlineQrUrl(null);
      });
    return () => {
      active = false;
    };
  }, [state?.officialGroupUrl, state?.qrCodeEnabled]);

  useEffect(() => {
    if (!state?.onboardingRequired || state.telegramVerificationStatus !== 'pending') return;
    const interval = window.setInterval(() => {
      void client.invalidateQueries({ queryKey: getGetAccountOnboardingStateQueryKey() });
    }, 5000);
    return () => window.clearInterval(interval);
  }, [client, state?.onboardingRequired, state?.telegramVerificationStatus]);

  if (onboarding.isLoading) {
    return (
      <div role="status" className="mt-8 flex min-h-[30vh] flex-col items-center justify-center gap-3 rounded-2xl border border-card-border bg-card p-8 text-center" data-testid="status-onboarding-loading">
        <LoaderCircle className="h-6 w-6 animate-spin text-primary" aria-hidden="true" />
        <p className="text-sm text-muted-foreground">Checking your onboarding status…</p>
      </div>
    );
  }

  if (onboarding.isError || !state) {
    return (
      <section role="alert" className="mt-8 rounded-2xl border border-destructive/30 bg-destructive/5 p-6" data-testid="alert-onboarding-error">
        <h2 className="font-display text-lg font-bold text-destructive">Could not verify onboarding status</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The User Dashboard stays locked until your Telegram onboarding status is confirmed by the server.
        </p>
        <button
          type="button"
          onClick={() => void onboarding.refetch()}
          data-testid="button-retry-onboarding"
          className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 py-2 text-xs font-bold text-primary-foreground hover:bg-primary/90"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Retry
        </button>
      </section>
    );
  }

  if (!state.onboardingRequired) {
    return <>{children}</>;
  }

  const telegramVerified = state.telegramVerificationStatus === 'verified' || !state.telegramVerificationRequired;
  const canStartVerification = state.botReadiness.readyForLiveVerification && !startVerify.isPending;

  const handleStartVerification = () => {
    setActionError('');
    setStatusMessage('');
    startVerify.mutate(undefined, {
      onSuccess: async (result) => {
        setBotDeepLink(result.botDeepLink);
        setTokenExpiresAt(result.expiresAt);
        setStatusMessage('Open our verification bot in Telegram and tap Start to verify your group membership.');
        await client.invalidateQueries({ queryKey: getGetAccountOnboardingStateQueryKey() });
      },
      onError: (error) => {
        setActionError(safeErrorDetails(error));
      },
    });
  };

  const handleCheckVerification = () => {
    setActionError('');
    setStatusMessage('');
    checkVerify.mutate(undefined, {
      onSuccess: async (updated) => {
        client.setQueryData(getGetAccountOnboardingStateQueryKey(), updated);
        if (updated.telegramVerificationStatus === 'verified') {
          setStatusMessage('Telegram account and official group membership verified. Confirm your details below to unlock the dashboard.');
        } else if (updated.lastFailureReason) {
          setActionError(updated.lastFailureReason);
        } else {
          setStatusMessage('Still waiting for Telegram bot confirmation. Join the official group and press Start in the verification bot.');
        }
      },
      onError: (error) => {
        setActionError(safeErrorDetails(error));
      },
    });
  };

  const handleConfirmAccount = () => {
    setActionError('');
    setStatusMessage('');
    confirmOnboarding.mutate(undefined, {
      onSuccess: async (result) => {
        client.setQueryData(getGetAccountOnboardingStateQueryKey(), result.state);
        await Promise.all([
          client.invalidateQueries({ queryKey: getGetAccountOnboardingStateQueryKey() }),
          client.invalidateQueries({ queryKey: getGetReferralDashboardQueryKey() }),
        ]);
      },
      onError: (error) => {
        setActionError(safeErrorDetails(error));
      },
    });
  };

  const handleSignOut = async () => {
    setSignOutPending(true);
    try {
      await signOut({ redirectUrl: import.meta.env.BASE_URL || '/' });
    } catch (error) {
      setSignOutPending(false);
      setActionError(safeErrorDetails(error));
    }
  };

  return (
    <section className="mt-6 space-y-6" data-testid="section-mandatory-telegram-onboarding">
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => void handleSignOut()}
          disabled={signOutPending}
          data-testid="button-onboarding-sign-out"
          className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs font-semibold text-muted-foreground transition hover:bg-secondary disabled:opacity-50"
        >
          {signOutPending ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : null}
          {signOutPending ? 'Signing out…' : 'Sign out'}
        </button>
      </div>
      <div className="rounded-2xl border border-primary/25 bg-[#edf4ed] p-5 sm:p-7">
        <p className="font-mono text-[11px] uppercase tracking-[.16em] text-primary">
          Mandatory onboarding · Step {telegramVerified ? '3' : state.telegramVerificationStatus === 'pending' ? '2' : '1'} of 3
        </p>
        <h2 className="font-display mt-2 text-2xl font-bold sm:text-3xl" data-testid="heading-onboarding-welcome">
          {state.welcomeHeadline}
        </h2>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">
          {state.welcomeMessage}
        </p>
        <div className="mt-4 grid gap-2 sm:grid-cols-3 text-xs">
          <div className={`rounded-xl border px-3.5 py-2.5 ${state.officialGroupUrl ? 'border-primary/30 bg-white/80' : 'border-border bg-white/60'}`}>
            <p className="font-mono text-[10px] uppercase text-primary">Step 1</p>
            <p className="mt-0.5 font-semibold">Join Official Telegram Group</p>
          </div>
          <div className={`rounded-xl border px-3.5 py-2.5 ${telegramVerified ? 'border-emerald-300 bg-emerald-50/80 text-emerald-900' : 'border-border bg-white/60'}`}>
            <p className="font-mono text-[10px] uppercase text-primary">Step 2</p>
            <p className="mt-0.5 font-semibold">
              {telegramVerified ? 'Telegram Verified' : 'Verify Telegram Account'}
            </p>
          </div>
          <div className={`rounded-xl border px-3.5 py-2.5 ${telegramVerified ? 'border-primary/40 bg-white' : 'border-border bg-white/40 text-muted-foreground'}`}>
            <p className="font-mono text-[10px] uppercase text-primary">Step 3</p>
            <p className="mt-0.5 font-semibold">Confirm &amp; Activate Referral Link</p>
          </div>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <article className="rounded-2xl border border-card-border bg-card p-5 sm:p-6" data-testid="card-onboarding-telegram-group">
          <p className="font-mono text-[10px] uppercase tracking-[.15em] text-primary">Step 1 · Official community</p>
          <h3 className="font-display mt-1 text-xl font-bold">{state.officialGroupTitle}</h3>
          <p className="mt-2 whitespace-pre-wrap text-xs leading-6 text-muted-foreground">{state.instructions}</p>

          {state.officialGroupUrl ? (
            <div className="mt-5 flex flex-col items-start gap-4 sm:flex-row sm:items-center">
              {inlineQrUrl && (
                <button
                  type="button"
                  onClick={() => setQrModalOpen(true)}
                  aria-label="Enlarge official Telegram group QR code"
                  data-testid="button-enlarge-onboarding-qr"
                  className="group relative shrink-0 rounded-xl border border-border bg-white p-2.5 shadow-sm transition hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <img
                    src={inlineQrUrl}
                    alt={`QR code for ${state.officialGroupTitle}`}
                    className="h-32 w-32"
                    data-testid="img-onboarding-group-qr"
                  />
                  <span className="mt-1.5 flex items-center justify-center gap-1 text-[10px] font-semibold text-primary">
                    <QrCode className="h-3 w-3" /> Enlarge QR
                  </span>
                </button>
              )}
              <div className="space-y-2.5">
                <a
                  href={state.officialGroupUrl}
                  target="_blank"
                  rel="noreferrer"
                  data-testid="link-onboarding-join-telegram"
                  className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 py-2 text-xs font-bold text-primary-foreground transition hover:bg-primary/90"
                >
                  Join Telegram
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
                {state.qrCodeEnabled !== false && (
                  <button
                    type="button"
                    onClick={() => setQrModalOpen(true)}
                    data-testid="button-onboarding-open-qr"
                    className="ml-2 inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-semibold hover:border-primary/40"
                  >
                    <QrCode className="h-3.5 w-3.5 text-primary" />
                    Scan QR
                  </button>
                )}
                <p className="text-[11px] leading-5 text-muted-foreground">
                  Both the Join Telegram button and QR code open the exact Admin-configured official group. Joining or scanning alone does not complete verification.
                </p>
              </div>
            </div>
          ) : (
            <p role="status" className="mt-4 rounded-xl border border-amber-300/70 bg-amber-50/70 p-3 text-xs text-amber-950">
              The official Telegram group link has not been configured by Admin yet.
            </p>
          )}
        </article>

        <article className="rounded-2xl border border-card-border bg-card p-5 sm:p-6" data-testid="card-onboarding-telegram-verify">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[.15em] text-primary">Step 2 · Bot verification</p>
              <h3 className="font-display mt-1 text-xl font-bold">Verify Telegram Account</h3>
            </div>
            <span
              data-testid="badge-telegram-verification-status"
              className={`rounded-full px-3 py-1 text-xs font-semibold ${
                state.telegramVerificationStatus === 'verified'
                  ? 'bg-emerald-50 text-emerald-800'
                  : state.telegramVerificationStatus === 'failed' || state.telegramVerificationStatus === 'revoked'
                    ? 'bg-destructive/10 text-destructive'
                    : state.telegramVerificationStatus === 'pending'
                      ? 'bg-amber-50 text-amber-900'
                      : 'bg-muted text-muted-foreground'
              }`}
            >
              {state.telegramVerificationStatus === 'verified'
                ? 'Verified'
                : state.telegramVerificationStatus === 'pending'
                  ? 'Awaiting bot confirmation'
                  : state.telegramVerificationStatus === 'failed'
                    ? 'Verification failed'
                    : state.telegramVerificationStatus === 'revoked'
                      ? 'Unlinked — verify again'
                      : 'Not verified'}
            </span>
          </div>

          {state.telegramVerificationStatus === 'verified' ? (
            <div className="mt-4 space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 text-xs text-emerald-950" data-testid="panel-telegram-verified-summary">
              <p className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                Telegram account verified
              </p>
              <dl className="grid gap-1.5 sm:grid-cols-2">
                <div>
                  <dt className="text-[10px] uppercase text-emerald-800/80">Telegram handle</dt>
                  <dd className="font-mono font-semibold">{state.telegramUsername ? `@${state.telegramUsername}` : `ID ${state.telegramUserId}`}</dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase text-emerald-800/80">Verified at</dt>
                  <dd className="font-semibold">{formatDateTime(state.telegramVerifiedAt) ?? 'Verified'}</dd>
                </div>
              </dl>
              {state.officialTelegramTaskVerified && (
                <p className="rounded-lg bg-white/80 px-3 py-2 text-[11px] font-medium text-emerald-900" data-testid="notice-official-telegram-task-verified">
                  Official Campaign Telegram Group Join task has been automatically marked verified.
                </p>
              )}
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              <p className="text-xs leading-5 text-muted-foreground">
                Our verification bot checks your actual membership in the official Telegram group and links your unique Telegram User ID to this account.
              </p>

              {!state.botReadiness.readyForLiveVerification && (
                <div role="alert" className="flex items-start gap-2 rounded-xl border border-amber-300/70 bg-amber-50/70 p-3 text-xs text-amber-950" data-testid="alert-bot-not-configured">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    Telegram bot verification is awaiting Admin configuration (bot credentials, a public webhook URL, the official group, and bot username). Verification cannot be bypassed.
                  </span>
                </div>
              )}

              {state.lastFailureReason && (
                <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive" data-testid="text-telegram-failure-reason">
                  {state.lastFailureReason}
                </p>
              )}

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleStartVerification}
                  disabled={!canStartVerification}
                  data-testid="button-start-telegram-verification"
                  className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 py-2 text-xs font-bold text-primary-foreground transition hover:bg-primary/90 disabled:opacity-50"
                >
                  {startVerify.isPending ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />}
                  Verify Telegram Account
                </button>
                <button
                  type="button"
                  onClick={handleCheckVerification}
                  disabled={checkVerify.isPending}
                  data-testid="button-check-telegram-verification"
                  className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border bg-background px-3.5 py-2 text-xs font-semibold hover:bg-secondary disabled:opacity-50"
                >
                  {checkVerify.isPending ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                  Check Status
                </button>
              </div>

              {botDeepLink && (
                <div className="rounded-xl border border-primary/25 bg-primary/[.04] p-3.5 space-y-2" data-testid="panel-telegram-bot-deeplink">
                  <p className="text-xs font-semibold text-foreground">Open the verification bot in Telegram and press Start:</p>
                  <a
                    href={botDeepLink}
                    target="_blank"
                    rel="noreferrer"
                    data-testid="link-telegram-bot-start"
                    className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-primary px-3.5 py-2 text-xs font-bold text-primary-foreground hover:bg-primary/90"
                  >
                    Open @{state.botUsername || 'VerificationBot'} in Telegram
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                  {tokenExpiresAt && (
                    <p className="text-[11px] text-muted-foreground">
                      Verification link expires at {formatDateTime(tokenExpiresAt)}.
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </article>
      </div>

      {telegramVerified && (
        <section className="rounded-2xl border border-primary/30 bg-card p-5 shadow-sm sm:p-6" data-testid="section-confirm-account-details">
          <div className="flex items-start gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
              <UserCheck className="h-5 w-5" />
            </span>
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[.15em] text-primary">Step 3 · Final confirmation</p>
              <h3 className="font-display mt-1 text-xl font-bold">Confirm Your Account Details</h3>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                Review your verified identity below. Confirming activates your personal referral link and unlocks your full User Dashboard.
              </p>
            </div>
          </div>

          <dl className="mt-5 grid gap-3 rounded-xl border border-border/80 bg-background/60 p-4 text-xs sm:grid-cols-3">
            <div>
              <dt className="font-mono text-[10px] uppercase text-muted-foreground">User ID</dt>
              <dd className="mt-1 break-all font-mono font-semibold" data-testid="confirm-user-id">{state.userId}</dd>
            </div>
            <div>
              <dt className="font-mono text-[10px] uppercase text-muted-foreground">Registered email</dt>
              <dd className="mt-1 break-all font-semibold" data-testid="confirm-user-email">{state.email ?? 'Verified account email'}</dd>
            </div>
            <div>
              <dt className="font-mono text-[10px] uppercase text-muted-foreground">Telegram account</dt>
              <dd className="mt-1 font-semibold" data-testid="confirm-user-telegram">
                {state.telegramUsername ? `@${state.telegramUsername}` : state.telegramUserId ? `ID ${state.telegramUserId}` : 'Not required'}
                {state.telegramVerificationStatus === 'verified' && <span className="ml-1.5 text-emerald-700">· Verified</span>}
              </dd>
            </div>
          </dl>

          <button
            type="button"
            onClick={handleConfirmAccount}
            disabled={confirmOnboarding.isPending}
            data-testid="button-confirm-and-activate-referral"
            className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-bold text-primary-foreground transition hover:bg-primary/90 disabled:opacity-50"
          >
            {confirmOnboarding.isPending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Link2 className="h-4 w-4" />}
            Confirm &amp; Generate My Referral Link
          </button>
        </section>
      )}

      {(statusMessage || actionError) && (
        <p
          role={actionError ? 'alert' : 'status'}
          data-testid={actionError ? 'alert-onboarding-action-error' : 'status-onboarding-action'}
          className={`rounded-xl border px-4 py-3 text-xs ${
            actionError
              ? 'border-destructive/30 bg-destructive/5 text-destructive'
              : 'border-primary/25 bg-primary/[.04] text-primary'
          }`}
        >
          {actionError || statusMessage}
        </p>
      )}

      <TaskQrModal
        open={qrModalOpen && Boolean(state.officialGroupUrl)}
        title={state.officialGroupTitle}
        url={state.officialGroupUrl}
        onClose={() => setQrModalOpen(false)}
      />
    </section>
  );
}
