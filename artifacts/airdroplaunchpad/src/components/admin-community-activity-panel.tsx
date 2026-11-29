import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getGetAdminCommunityActivitySettingsQueryKey,
  useGetAdminCommunityActivitySettings,
  useUpdateAdminCommunityActivitySettings,
} from '@workspace/api-client-react';
import { Activity, LoaderCircle, RefreshCw, Save, ShieldCheck } from 'lucide-react';

export default function AdminCommunityActivityPanel() {
  const client = useQueryClient();
  const settings = useGetAdminCommunityActivitySettings();
  const update = useUpdateAdminCommunityActivitySettings();
  const [publicEnabled, setPublicEnabled] = useState<boolean | null>(null);
  const [rate, setRate] = useState<number | null>(null);
  const [feedback, setFeedback] = useState('');

  const enabledValue = publicEnabled ?? settings.data?.publicEnabled ?? true;
  const rateValue = rate ?? settings.data?.notificationsPerMinute ?? 1;

  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFeedback('');
    update.mutate({ data: { publicEnabled: enabledValue, notificationsPerMinute: rateValue as 1 | 2 | 3 } }, {
      onSuccess: async (saved) => {
        setPublicEnabled(saved.publicEnabled);
        setRate(saved.notificationsPerMinute);
        await client.invalidateQueries({ queryKey: getGetAdminCommunityActivitySettingsQueryKey() });
        setFeedback('Community activity settings saved.');
      },
      onError: () => setFeedback('Settings could not be saved. Retry the action.'),
    });
  };

  return (
    <section className="mt-8 overflow-hidden rounded-2xl border border-card-border bg-card shadow-sm" aria-labelledby="admin-community-activity-heading" data-testid="section-admin-community-activity">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border/70 px-5 py-5 sm:px-6">
        <div className="flex items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><Activity className="h-5 w-5" aria-hidden="true" /></span>
          <div><p className="font-mono text-[10px] uppercase tracking-[.15em] text-primary">Community activity</p><h2 id="admin-community-activity-heading" className="mt-1 text-lg font-bold">Public notification controls</h2><p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">Only server-recorded activities are eligible. Excess pop-ups are skipped; the latest-activity feed remains available.</p></div>
        </div>
        <button type="button" onClick={() => settings.refetch()} disabled={settings.isFetching} aria-label="Refresh community activity settings" data-testid="button-refresh-community-activity-settings" className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-border px-3 text-xs font-semibold text-muted-foreground hover:bg-secondary disabled:opacity-50"><RefreshCw className={`h-3.5 w-3.5 ${settings.isFetching ? 'animate-spin' : ''}`} />Refresh</button>
      </header>
      {settings.isLoading ? <div className="space-y-3 p-5" role="status" aria-label="Loading community activity settings"><div className="skeleton h-12 rounded-lg" /><div className="skeleton h-12 rounded-lg" /></div> :
        settings.isError ? <div role="alert" className="p-5 text-sm text-destructive" data-testid="error-admin-community-activity">Activity settings could not load. <button type="button" onClick={() => settings.refetch()} className="font-semibold underline">Retry</button></div> :
        <form onSubmit={save} className="space-y-5 p-5 sm:p-6" data-testid="form-admin-community-activity">
          <label className="flex items-center justify-between gap-4 rounded-xl border border-border/80 bg-background/60 p-4">
            <span><span className="block text-sm font-semibold">Public activity pop-ups</span><span className="mt-1 block text-[11px] leading-5 text-muted-foreground">Turn the bottom-right notifications on or off for visitors and signed-in users.</span></span>
            <input type="checkbox" checked={enabledValue} onChange={(event) => setPublicEnabled(event.target.checked)} data-testid="switch-public-community-activity" className="h-5 w-5 accent-primary" />
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-xs font-semibold text-muted-foreground">Maximum notifications per minute
              <select value={rateValue} onChange={(event) => setRate(Number(event.target.value))} data-testid="select-community-activity-rate" className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm text-foreground">
                <option value={1}>1 per minute</option><option value={2}>2 per minute</option><option value={3}>3 per minute</option>
              </select>
            </label>
            <div className="rounded-xl border border-border/80 bg-muted/30 p-3.5" data-testid="text-community-activity-duration">
              <p className="text-xs font-semibold">Popup display duration</p><p className="mt-1 text-sm font-bold">5 seconds · fixed</p><p className="mt-1 text-[10px] leading-4 text-muted-foreground">Each notification disappears automatically after five seconds.</p>
            </div>
          </div>
          <p className="flex items-start gap-2 rounded-lg bg-primary/[.04] px-3 py-2.5 text-[11px] leading-5 text-muted-foreground"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />Maximum frequency is capped at three per minute. If more events occur, the excess events are skipped and are not queued for later pop-ups.</p>
          {feedback && <p role={feedback.includes('could not') ? 'alert' : 'status'} data-testid="status-admin-community-activity" className={`text-xs ${feedback.includes('could not') ? 'text-destructive' : 'text-primary'}`}>{feedback}</p>}
          <button type="submit" disabled={update.isPending || settings.isFetching} data-testid="button-save-community-activity-settings" className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50">{update.isPending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}{update.isPending ? 'Saving settings…' : 'Save settings'}</button>
        </form>}
    </section>
  );
}
