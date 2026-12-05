import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getGetAdminCommunityActivitySettingsQueryKey,
  useGetAdminCommunityActivitySettings,
  useUpdateAdminCommunityActivitySettings,
  type AdminCommunityActivitySettings,
  type CommunityActivityEventType,
} from '@workspace/api-client-react';
import { Activity, Check, Copy, LoaderCircle, RefreshCw, Save, ShieldCheck } from 'lucide-react';
import QueryErrorNotice from '@/components/query-error-notice';
import { safeErrorDetails } from '@/lib/error-feedback';

const eventOptions: { value: CommunityActivityEventType; label: string; detail: string }[] = [
  { value: 'user_joined', label: 'Participant joined', detail: 'New community registrations' },
  { value: 'task_completed', label: 'Task completed', detail: 'Verified campaign tasks' },
  { value: 'referral_reward_accrued', label: 'Referral reward accrued', detail: 'Recorded referral rewards' },
  { value: 'claim_verified', label: 'Claim verified', detail: 'Confirmed reward claims' },
  { value: 'deposit_verified', label: 'Deposit verified', detail: 'Confirmed campaign deposits' },
  { value: 'withdrawal_verified', label: 'Withdrawal verified', detail: 'Confirmed withdrawals' },
];

type SettingsDraft = Partial<AdminCommunityActivitySettings>;

export default function AdminCommunityActivityPanel() {
  const client = useQueryClient();
  const settings = useGetAdminCommunityActivitySettings();
  const update = useUpdateAdminCommunityActivitySettings();
  const [draft, setDraft] = useState<SettingsDraft>({});
  const [feedback, setFeedback] = useState('');
  const [errorDetails, setErrorDetails] = useState('');
  const [copyFeedback, setCopyFeedback] = useState('');
  const value = { ...settings.data, ...draft } as AdminCommunityActivitySettings | undefined;

  const change = <K extends keyof AdminCommunityActivitySettings>(key: K, next: AdminCommunityActivitySettings[K]) => {
    setDraft((current) => ({ ...current, [key]: next }));
    setFeedback('');
    setErrorDetails('');
    setCopyFeedback('');
  };

  const toggleEvent = (eventType: CommunityActivityEventType) => {
    if (!value) return;
    const enabled = value.enabledEventTypes.includes(eventType);
    change('enabledEventTypes', enabled
      ? value.enabledEventTypes.filter((item) => item !== eventType)
      : [...value.enabledEventTypes, eventType]);
  };

  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!value) return;
    setFeedback('');
    setErrorDetails('');
    setCopyFeedback('');
    update.mutate({
      data: {
        publicEnabled: value.publicEnabled,
        notificationsPerMinute: value.notificationsPerMinute,
        enabledEventTypes: value.enabledEventTypes,
        minimumIntervalSeconds: value.minimumIntervalSeconds,
        popupDurationSeconds: value.popupDurationSeconds,
        maxSimultaneousPopups: value.maxSimultaneousPopups,
      },
    }, {
      onSuccess: async (saved) => {
        setDraft(saved);
        await client.invalidateQueries({ queryKey: getGetAdminCommunityActivitySettingsQueryKey() });
        setFeedback('Community activity settings saved.');
      },
      onError: (error) => {
        setFeedback('Settings could not be saved.');
        setErrorDetails(safeErrorDetails(error));
      },
    });
  };

  const copyError = async () => {
    try {
      await navigator.clipboard.writeText(errorDetails);
      setCopyFeedback('Error details copied.');
    } catch {
      setCopyFeedback('Copy unavailable. Select the error text to copy it.');
    }
  };

  return (
    <section className="mt-8 overflow-hidden rounded-2xl border border-card-border bg-card shadow-sm" aria-labelledby="admin-community-activity-heading" data-testid="section-admin-community-activity">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border/70 px-5 py-5 sm:px-6">
        <div className="flex items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><Activity className="h-5 w-5" aria-hidden="true" /></span>
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[.15em] text-primary">Community activity</p>
            <h2 id="admin-community-activity-heading" className="mt-1 text-lg font-bold">Public notification controls</h2>
            <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">Choose which verified events may appear and set a measured pace. The public activity feed remains separate from these temporary notifications.</p>
          </div>
        </div>
        <button type="button" onClick={() => settings.refetch()} disabled={settings.isFetching} aria-label="Refresh community activity settings" data-testid="button-refresh-community-activity-settings" className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-border px-3 text-xs font-semibold text-muted-foreground transition-colors hover:bg-secondary disabled:opacity-50">
          <RefreshCw className={`h-3.5 w-3.5 ${settings.isFetching ? 'animate-spin' : ''}`} aria-hidden="true" />Refresh
        </button>
      </header>

      {settings.isLoading ? (
        <div className="space-y-3 p-5" role="status" aria-label="Loading community activity settings"><div className="skeleton h-12 rounded-lg" /><div className="skeleton h-24 rounded-lg" /><div className="skeleton h-20 rounded-lg" /></div>
      ) : settings.isError ? (
        <div className="p-5" data-testid="error-admin-community-activity">
          <QueryErrorNotice title="Activity settings could not load" error={settings.error} onRetry={() => settings.refetch()} />
        </div>
      ) : value ? (
        <form onSubmit={save} className="space-y-6 p-5 sm:p-6" data-testid="form-admin-community-activity">
          <div className={`flex items-center justify-between gap-4 rounded-xl border p-4 transition-colors ${value.publicEnabled ? 'border-primary/25 bg-primary/[.045]' : 'border-border/80 bg-background/60'}`}>
            <div className="min-w-0">
              <p className="text-sm font-semibold">Public activity pop-ups</p>
              <p className="mt-1 max-w-xl text-[11px] leading-5 text-muted-foreground">When off, no activity notifications are shown to visitors or participants. The latest-activity feed remains visible.</p>
            </div>
            <label className="relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center" aria-label="Enable public activity pop-ups">
              <input type="checkbox" checked={value.publicEnabled} onChange={(event) => change('publicEnabled', event.target.checked)} data-testid="switch-public-community-activity" className="peer sr-only" />
              <span className="absolute inset-0 rounded-full bg-muted transition-colors peer-checked:bg-primary peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2" />
              <span className="absolute left-1 h-5 w-5 rounded-full bg-card shadow-sm transition-transform peer-checked:translate-x-5" />
            </label>
          </div>

          <fieldset className="space-y-3">
            <legend className="text-xs font-bold uppercase tracking-[.1em] text-muted-foreground">Eligible event types</legend>
            <p className="text-[11px] leading-5 text-muted-foreground">Only selected, server-recorded event types can appear in pop-ups.</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {eventOptions.map((option) => {
                const selected = value.enabledEventTypes.includes(option.value);
                return (
                  <label key={option.value} className={`flex cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-3 transition-colors ${selected ? 'border-primary/30 bg-primary/[.035]' : 'border-border/80 bg-background/50 hover:bg-muted/50'}`}>
                    <input type="checkbox" checked={selected} onChange={() => toggleEvent(option.value)} data-testid={`checkbox-community-event-${option.value}`} className="peer sr-only" />
                    <span aria-hidden="true" className={`grid h-5 w-5 shrink-0 place-items-center rounded-md border transition-colors ${selected ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-background text-transparent'}`}><Check className="h-3 w-3" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-semibold text-foreground">{option.label}</span>
                      <span className="mt-0.5 block text-[10px] leading-4 text-muted-foreground">{option.detail}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="rounded-xl border border-border/80 bg-background/50 p-3.5 text-xs font-semibold">
              Maximum notifications per minute
              <select value={value.notificationsPerMinute} onChange={(event) => change('notificationsPerMinute', Number(event.target.value) as 1 | 2 | 3)} data-testid="select-community-activity-rate" className="mt-2 w-full rounded-lg border border-input bg-card px-3 py-2.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <option value={1}>1 per minute</option><option value={2}>2 per minute</option><option value={3}>3 per minute</option>
              </select>
            </label>

            <label className="rounded-xl border border-border/80 bg-background/50 p-3.5 text-xs font-semibold">
              Minimum interval
              <span className="mt-2 flex items-center gap-3">
                <input type="range" min={1} max={60} step={1} value={value.minimumIntervalSeconds} onChange={(event) => change('minimumIntervalSeconds', Number(event.target.value))} data-testid="range-community-activity-interval" aria-label="Minimum seconds between notifications" className="h-2 min-w-0 flex-1 cursor-pointer accent-primary" />
                <span className="w-[4.25rem] rounded-lg border border-input bg-card px-2 py-2 text-center font-mono text-xs tabular-nums">{value.minimumIntervalSeconds}s</span>
              </span>
              <span className="mt-1.5 block text-[10px] font-normal text-muted-foreground">Between 1 and 60 seconds</span>
            </label>

            <label className="rounded-xl border border-border/80 bg-background/50 p-3.5 text-xs font-semibold">
              Popup duration
              <select value={value.popupDurationSeconds} onChange={(event) => change('popupDurationSeconds', Number(event.target.value) as 5 | 6 | 7)} data-testid="select-community-activity-duration" className="mt-2 w-full rounded-lg border border-input bg-card px-3 py-2.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <option value={5}>5 seconds</option><option value={6}>6 seconds</option><option value={7}>7 seconds</option>
              </select>
              <span className="mt-1.5 block text-[10px] font-normal text-muted-foreground">Each pop-up dismisses automatically</span>
            </label>

            <label className="rounded-xl border border-border/80 bg-background/50 p-3.5 text-xs font-semibold">
              Concurrent pop-ups
              <select value={value.maxSimultaneousPopups} onChange={(event) => change('maxSimultaneousPopups', Number(event.target.value) as 1 | 2 | 3)} data-testid="select-community-activity-concurrency" className="mt-2 w-full rounded-lg border border-input bg-card px-3 py-2.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <option value={1}>1 at a time</option><option value={2}>2 at a time</option><option value={3}>3 at a time</option>
              </select>
              <span className="mt-1.5 block text-[10px] font-normal text-muted-foreground">Maximum visible at once</span>
            </label>
          </div>

          <div className="flex flex-col gap-3 border-t border-border/70 pt-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="flex items-start gap-2 rounded-lg bg-primary/[.04] px-3 py-2.5 text-[11px] leading-5 text-muted-foreground">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              Notifications contain only server-recorded community events. Anything outside the rate, interval, or display limit is skipped.
            </p>
            <div className="flex shrink-0 flex-wrap items-center gap-3">
              {feedback && <div className="space-y-1">
                <p role={feedback.includes('could not') ? 'alert' : 'status'} data-testid="status-admin-community-activity" className={`text-xs ${feedback.includes('could not') ? 'text-destructive' : 'text-primary'}`}>{feedback}</p>
                {errorDetails && <>
                  <code data-testid="error-details-admin-community-activity" className="block max-w-sm whitespace-pre-wrap break-words font-mono text-[10px] text-destructive">{errorDetails}</code>
                  <button type="button" onClick={() => void copyError()} data-testid="button-copy-admin-community-activity-error" className="inline-flex items-center gap-1 text-[10px] font-semibold text-destructive underline"><Copy className="h-3 w-3" aria-hidden="true" />Copy error details</button>
                  {copyFeedback && <span role="status" className="ml-2 text-[10px]">{copyFeedback}</span>}
                </>}
              </div>}
              <button type="submit" disabled={update.isPending || settings.isFetching} data-testid="button-save-community-activity-settings" className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50">
                {update.isPending ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Save className="h-4 w-4" aria-hidden="true" />}
                {update.isPending ? 'Saving settings…' : 'Save settings'}
              </button>
            </div>
          </div>
        </form>
      ) : null}
    </section>
  );
}
