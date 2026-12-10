import { useEffect, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getGetMyCommunityVotingCampaignQueryKey,
  useGetMyCommunityVotingCampaign,
  useSubmitMyCommunityVotingCampaign,
  useUpdateMyCommunityVotingCampaign,
} from '@workspace/api-client-react';
import { ArrowUpRight, CalendarClock, CircleAlert, LoaderCircle, Save, ShieldCheck } from 'lucide-react';

const control = 'mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15';
const localDate = (value: string | null | undefined) => {
  if (!value) return '';
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

export function CommunityVotingOwner({ projectId, locked = false }: { projectId: string; locked?: boolean }) {
  const client = useQueryClient();
  const key = getGetMyCommunityVotingCampaignQueryKey(projectId);
  const query = useGetMyCommunityVotingCampaign(projectId, { query: { queryKey: key, staleTime: 15_000 } });
  const update = useUpdateMyCommunityVotingCampaign();
  const submit = useSubmitMyCommunityVotingCampaign();
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [rewardId, setRewardId] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    if (!query.data) return;
    const { campaign } = query.data;
    setStartsAt(localDate(campaign.startsAt));
    setEndsAt(localDate(campaign.endsAt));
    setRewardId(campaign.rewardCampaignId ?? '');
  }, [query.data]);
  const save = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    if (!startsAt || !endsAt || new Date(startsAt) >= new Date(endsAt)) {
      setError('Choose a valid schedule. The end must be after the start.');
      return;
    }
    try {
      await update.mutateAsync({ projectId, data: { startsAt: new Date(startsAt).toISOString(), endsAt: new Date(endsAt).toISOString(), rewardCampaignId: rewardId || null } });
      await client.invalidateQueries({ queryKey: key });
      setMessage('Voting draft saved. It remains private until Admin review and publication.');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'The voting draft could not be saved.'); }
  };
  const sendForReview = async () => {
    setError('');
    try {
      if (!startsAt || !endsAt || new Date(startsAt) >= new Date(endsAt)) {
        setError('Choose a valid schedule and save the draft before review.');
        return;
      }
    if (new Date(endsAt) <= new Date()) {
      setError('The voting end must be in the future.');
      return;
    }
    if (!rewardId && campaign?.rewardConfigurationRequired) {
      setError('Link an existing reward campaign before submitting for Admin review.');
      return;
    }
      await update.mutateAsync({ projectId, data: { startsAt: new Date(startsAt).toISOString(), endsAt: new Date(endsAt).toISOString(), rewardCampaignId: rewardId || null } });
      await submit.mutateAsync({ projectId });
      await client.invalidateQueries({ queryKey: key });
      setMessage('Voting draft submitted for Admin review. Owners cannot approve or publish the campaign.');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not submit this voting draft.'); }
  };
  const campaign = query.data?.campaign;
  return <section className="mt-5 rounded-2xl border border-[#c9dbcd] bg-[#f4f8f3] p-4 sm:p-5" data-testid={`owner-voting-draft-${projectId}`}>
     <div className="flex items-start gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#e0eee3] text-primary"><CalendarClock className="h-5 w-5" /></span><div><p className="font-mono text-[9px] uppercase tracking-[.15em] text-primary">E-Voting Reward Configuration</p><h4 className="font-display mt-1 text-lg font-bold">Linked voting campaign draft</h4><p className="mt-1 text-xs leading-5 text-muted-foreground">One automatically linked draft for this listing. Admin’s current policy makes the reward campaign {campaign?.rewardConfigurationRequired ? 'required' : 'optional'} for this listing. Task rewards remain separate from voting and must use the existing verified claim flow.</p></div></div>
     {locked && <p role="status" className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">This project is locked by Admin. The voting draft is read-only until the lock is removed.</p>}
    {query.isLoading ? <div role="status" className="mt-4 space-y-2"><div className="skeleton h-5 w-1/3 rounded" /><div className="skeleton h-20 rounded-xl" /></div>
      : query.isError || !query.data ? <div role="alert" className="mt-4 rounded-lg border border-destructive/20 bg-destructive/5 p-3 text-xs text-destructive" data-testid="alert-owner-voting-load">Linked voting draft is unavailable. <button type="button" onClick={() => void query.refetch()} className="underline" data-testid="button-retry-owner-voting">Retry</button></div>
        : <>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-3 py-2.5"><div><p className="text-xs font-bold">{campaign?.projectName}</p><p className="mt-1 font-mono text-[9px] uppercase text-muted-foreground">Status · {campaign?.status.replace('_', ' ')}</p></div><span className={`rounded-full px-2.5 py-1 font-mono text-[9px] uppercase ${campaign?.status === 'approved' ? 'bg-[#e3f2e7] text-[#286f55]' : 'bg-muted text-muted-foreground'}`} data-testid={`status-owner-voting-${projectId}`}>{campaign?.status.replace('_', ' ')}</span></div>
          {campaign?.reviewReason && <p className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs leading-5 text-amber-950" data-testid="text-owner-voting-review-note">Admin note: {campaign.reviewReason}</p>}
          <form onSubmit={save} className="mt-4 grid gap-3 sm:grid-cols-2" data-testid="form-owner-voting-draft">
            <label className="text-xs font-semibold">Voting starts<input type="datetime-local" value={startsAt} onChange={(event) => setStartsAt(event.target.value)} className={control} required disabled={locked} data-testid="input-owner-voting-start" /></label>
            <label className="text-xs font-semibold">Voting ends<input type="datetime-local" value={endsAt} onChange={(event) => setEndsAt(event.target.value)} className={control} required disabled={locked} data-testid="input-owner-voting-end" /></label>
            <label className="text-xs font-semibold sm:col-span-2">Linked reward campaign {campaign?.rewardConfigurationRequired && <span className="text-primary">(required)</span>}<select required={campaign?.rewardConfigurationRequired ?? true} value={rewardId} onChange={(event) => setRewardId(event.target.value)} className={control} disabled={locked} data-testid="select-owner-voting-reward"><option value="">No reward campaign linked</option>{query.data.rewardCampaigns.map((reward) => <option key={reward.id} value={reward.id}>{reward.name} · {reward.tokenSymbol} · {reward.status}</option>)}</select><span className="mt-1 block font-normal leading-5 text-muted-foreground">Only existing project reward campaigns are available. Reward amounts continue to come from their configured tasks, never from votes.</span></label>
            <div className="sm:col-span-2"><p className="flex items-start gap-2 rounded-lg bg-card px-3 py-2.5 text-[10px] leading-5 text-muted-foreground"><ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />This listing owner can edit and submit this draft only. Community voting does not itself award tokens or task rewards.</p></div>
            {error && <p role="alert" className="sm:col-span-2 rounded-lg border border-destructive/20 bg-destructive/5 p-2.5 text-xs text-destructive" data-testid="alert-owner-voting-form"><CircleAlert className="mr-1 inline h-3.5 w-3.5" />{error}</p>}
            {message && <p role="status" className="sm:col-span-2 rounded-lg border border-primary/20 bg-primary/[.04] p-2.5 text-xs text-primary" data-testid="status-owner-voting-feedback">{message}</p>}
            <div className="flex flex-wrap gap-2 sm:col-span-2">
              <button type="submit" disabled={locked || update.isPending || submit.isPending || !['draft', 'changes_requested'].includes(campaign?.status ?? '')} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border bg-card px-3.5 text-xs font-bold transition hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50" data-testid="button-save-owner-voting"><Save className="h-4 w-4" />{update.isPending ? 'Saving…' : 'Save draft'}</button>
              <button type="button" onClick={() => void sendForReview()} disabled={locked || update.isPending || submit.isPending || !['draft', 'changes_requested'].includes(campaign?.status ?? '')} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-3.5 text-xs font-bold text-primary-foreground transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50" data-testid="button-submit-owner-voting">{submit.isPending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <ArrowUpRight className="h-4 w-4" />}{submit.isPending ? 'Submitting…' : 'Submit for Admin review'}</button>
            </div>
          </form>
        </>}
  </section>;
}
