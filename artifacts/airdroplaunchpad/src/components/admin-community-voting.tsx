import { useEffect, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getGetAdminCommunityVotingSettingsQueryKey,
  getGetPublicCommunityVotingCampaignQueryKey,
  getListAdminCommunityVotingCampaignsQueryKey,
  getListPublicCommunityVotingCampaignsQueryKey,
  useActivateAdminCommunityVotingCampaign,
  useGetAdminCommunityVotingSettings,
  useListAdminCommunityVotingCampaigns,
  useReviewCommunityVotingCampaign,
  useUpdateAdminCommunityVotingCampaign,
  useUpdateAdminCommunityVotingSettings,
} from '@workspace/api-client-react';
import type { CommunityVotingAdminCampaign } from '@workspace/api-client-react';
import { Check, CircleAlert, CircleCheck, CircleX, Eye, EyeOff, Gauge, LoaderCircle, Save, ShieldCheck, SlidersHorizontal } from 'lucide-react';
import { bscTestnet } from 'viem/chains';
import { createWalletClient, custom } from 'viem';
import { communityVotingAbi, communityVotingCampaignIdToBytes32 } from '@workspace/community-voting-contract';

const inputClass = 'mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-xs outline-none focus:border-primary focus:ring-2 focus:ring-primary/15';
const dateLocal = (value: string | null) => {
  if (!value) return '';
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
const reasons: Record<string, string> = {
  not_ready: 'Not ready: thresholds are missing or invalid.',
  minimum_not_met: 'Minimum participation is not met.',
  target_not_met: 'Positive-vote target is not met.',
  negative_majority: 'Yes votes must be strictly greater than no votes.',
  admin_review_recommended: 'Thresholds are met. Admin review is recommended; this does not publish the project.',
};

function readinessLine(label: string, passed: boolean | null | undefined) {
  return <div className="flex items-center justify-between gap-3 border-t border-border/60 py-2 text-xs" key={label} data-testid={`readiness-check-${label.toLowerCase().replaceAll(' ', '-')}`}><span>{label}</span><span className={`inline-flex items-center gap-1.5 font-semibold ${passed ? 'text-[#28735c]' : 'text-amber-800'}`}>{passed ? <CircleCheck className="h-3.5 w-3.5" /> : <CircleAlert className="h-3.5 w-3.5" />}{passed ? 'Verified' : 'Not ready'}</span></div>;
}

function SettingsPanel() {
  const client = useQueryClient();
  const settingsQuery = useGetAdminCommunityVotingSettings({ query: { queryKey: getGetAdminCommunityVotingSettingsQueryKey(), staleTime: 10_000 } });
  const saveSettings = useUpdateAdminCommunityVotingSettings();
  const [contractAddress, setContractAddress] = useState('');
  const [authorizerAddress, setAuthorizerAddress] = useState('');
  const [firstBlock, setFirstBlock] = useState('');
  const [enabled, setEnabled] = useState(false);
  const [requireRewardCampaignForNewListings, setRequireRewardCampaignForNewListings] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    if (!settingsQuery.data) return;
    setContractAddress(settingsQuery.data.contractAddress ?? '');
    setAuthorizerAddress(settingsQuery.data.authorizerAddress ?? '');
    setFirstBlock(settingsQuery.data.firstBlock === null ? '' : String(settingsQuery.data.firstBlock));
    setEnabled(settingsQuery.data.isEnabled);
    setRequireRewardCampaignForNewListings(settingsQuery.data.requireRewardCampaignForNewListings);
  }, [settingsQuery.data]);
  const settings = settingsQuery.data;
  const save = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    try {
      await saveSettings.mutateAsync({ data: {
        contractAddress: contractAddress.trim() || null,
        authorizerAddress: authorizerAddress.trim() || null,
        firstBlock: firstBlock.trim() ? Number(firstBlock) : null,
        isEnabled: enabled,
        requireRewardCampaignForNewListings,
      } });
      await client.invalidateQueries({ queryKey: getGetAdminCommunityVotingSettingsQueryKey() });
      setMessage('Testnet settings saved. Readiness is verified independently by the backend.');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Settings could not be saved.'); }
  };
  return <section className="rounded-2xl border border-card-border bg-card p-4 shadow-sm sm:p-5" data-testid="panel-voting-testnet-readiness">
    <div className="flex items-start justify-between gap-3"><div><p className="font-mono text-[9px] uppercase tracking-[.15em] text-primary">Network control plane</p><h2 className="font-display mt-1 text-xl font-bold">Testnet readiness</h2><p className="mt-1 text-xs leading-5 text-muted-foreground">Voting stays disabled unless backend readiness is true and Admin explicitly enables it. This interface does not deploy contracts.</p></div><span className={`rounded-full px-3 py-1.5 font-mono text-[9px] uppercase ${settings?.ready && settings.isEnabled ? 'bg-[#e5f2e7] text-[#286f55]' : 'bg-amber-50 text-amber-900'}`} data-testid="status-voting-system">{settings?.ready && settings.isEnabled ? 'Ready · enabled' : 'Disabled'}</span></div>
    {settingsQuery.isLoading ? <div role="status" className="mt-4 grid gap-2 sm:grid-cols-2"><div className="skeleton h-20 rounded-xl" /><div className="skeleton h-20 rounded-xl" /></div>
      : settingsQuery.isError || !settings ? <div role="alert" className="mt-4 rounded-lg border border-destructive/20 bg-destructive/5 p-3 text-xs text-destructive" data-testid="alert-voting-settings">Testnet settings could not load. <button type="button" onClick={() => void settingsQuery.refetch()} className="underline">Retry</button></div>
        : <>
          <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_1.1fr]">
            <div className="rounded-xl border border-border bg-background/60 p-4">
              <div className="mb-2 flex items-center gap-2"><Gauge className="h-4 w-4 text-primary" /><h3 className="text-xs font-bold">Backend checks · {settings.networkName} · chain {settings.chainId}</h3></div>
              {readinessLine('RPC configured', settings.rpcConfigured)}
              {readinessLine('Signer key configured', settings.signerKeyConfigured)}
              {readinessLine('Chain verified', settings.chainVerified)}
              {readinessLine('Contract bytecode verified', settings.contractCodeVerified)}
              {readinessLine('Signer matches authorizer', settings.signerMatches)}
              {readinessLine('Deployment block finalized', settings.deploymentBlockVerified)}
              {readinessLine('Contract is not paused', !settings.contractPaused)}
              <div className="mt-2 grid grid-cols-2 gap-2"><div className="rounded-lg bg-card p-2"><p className="font-mono text-[8px] uppercase text-muted-foreground">First indexed block</p><p className="mt-1 font-mono text-xs">{settings.firstBlock ?? 'Not set'}</p></div><div className="rounded-lg bg-card p-2"><p className="font-mono text-[8px] uppercase text-muted-foreground">Last indexed block</p><p className="mt-1 font-mono text-xs">{settings.lastIndexedBlock}</p></div></div>
              {settings.blockReason && <p className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-[10px] leading-5 text-amber-950" data-testid="text-voting-block-reason">{settings.blockReason}</p>}
            </div>
            <form onSubmit={save} className="rounded-xl border border-border bg-background/60 p-4" data-testid="form-voting-settings">
              <div className="mb-3 flex items-center gap-2"><SlidersHorizontal className="h-4 w-4 text-primary" /><h3 className="text-xs font-bold">Public network references</h3></div>
              <label className="block text-[10px] font-semibold">Contract address<input value={contractAddress} onChange={(event) => setContractAddress(event.target.value)} className={inputClass} placeholder="0x…" data-testid="input-voting-contract-address" /></label>
              <label className="mt-3 block text-[10px] font-semibold">Authorizer public address<input value={authorizerAddress} onChange={(event) => setAuthorizerAddress(event.target.value)} className={inputClass} placeholder="0x…" data-testid="input-voting-authorizer-address" /></label>
              <label className="mt-3 block text-[10px] font-semibold">First index block<input type="number" min="0" value={firstBlock} onChange={(event) => setFirstBlock(event.target.value)} className={inputClass} placeholder="Block number" data-testid="input-voting-first-block" /></label>
              <label className="mt-3 flex cursor-pointer items-start gap-2 rounded-lg border border-border bg-card p-3 text-xs"><input type="checkbox" checked={requireRewardCampaignForNewListings} onChange={(event) => setRequireRewardCampaignForNewListings(event.target.checked)} className="mt-0.5 accent-primary" data-testid="checkbox-voting-reward-required" /><span><strong>Require task rewards for new voting listings</strong><span className="mt-1 block text-[10px] leading-4 text-muted-foreground">On by default. This changes new listings only; existing voting drafts keep their saved requirement.</span></span></label>
              <label className="mt-3 flex cursor-pointer items-start gap-2 rounded-lg border border-border bg-card p-3 text-xs"><input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} className="mt-0.5 accent-primary" data-testid="checkbox-voting-enable" /><span><strong>Enable community voting</strong><span className="mt-1 block text-[10px] leading-4 text-muted-foreground">Backend readiness must also report ready before the public system opens.</span></span></label>
              <div className="mt-3 flex flex-wrap items-center gap-2"><button type="submit" disabled={saveSettings.isPending} className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-primary px-3 text-xs font-bold text-primary-foreground disabled:opacity-50" data-testid="button-save-voting-settings">{saveSettings.isPending ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}Save settings</button>{message && <span role="status" className="text-[10px] text-primary" data-testid="status-voting-settings">{message}</span>}</div>
              {error && <p role="alert" className="mt-2 text-[10px] text-destructive" data-testid="alert-voting-settings-save">{error}</p>}
            </form>
          </div>
          <p className="mt-3 text-[10px] leading-5 text-muted-foreground">Configured contract: <span className="font-mono">{settings.contractAddress || 'Not configured'}</span> · Authorizer: <span className="font-mono">{settings.authorizerAddress || 'Not configured'}</span></p>
        </>}
  </section>;
}

function CampaignControls({ campaign, settingsReady, contractAddress, refresh }: { campaign: CommunityVotingAdminCampaign; settingsReady: boolean; contractAddress: string | null; refresh: () => Promise<unknown> }) {
  const client = useQueryClient();
  const update = useUpdateAdminCommunityVotingCampaign();
  const review = useReviewCommunityVotingCampaign();
  const activate = useActivateAdminCommunityVotingCampaign();
  const [startsAt, setStartsAt] = useState(dateLocal(campaign.startsAt));
  const [endsAt, setEndsAt] = useState(dateLocal(campaign.endsAt));
  const [minimum, setMinimum] = useState(campaign.minimumParticipation === null ? '' : String(campaign.minimumParticipation));
  const [target, setTarget] = useState(String(campaign.positiveVoteTarget || 10000));
  const [displayOrder, setDisplayOrder] = useState(String(campaign.displayOrder));
  const [visible, setVisible] = useState(campaign.isPubliclyVisible);
  const [enabled, setEnabled] = useState(campaign.isEnabled);
  const [reason, setReason] = useState(campaign.reviewReason ?? '');
  const [txHash, setTxHash] = useState('');
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const [configurePending, setConfigurePending] = useState(false);
  useEffect(() => {
    setStartsAt(dateLocal(campaign.startsAt));
    setEndsAt(dateLocal(campaign.endsAt));
    setMinimum(campaign.minimumParticipation === null ? '' : String(campaign.minimumParticipation));
    setTarget(String(campaign.positiveVoteTarget || 10000));
    setDisplayOrder(String(campaign.displayOrder));
    setVisible(campaign.isPubliclyVisible);
    setEnabled(campaign.isEnabled);
    setReason(campaign.reviewReason ?? '');
    if (campaign.contractCampaignCreated) setTxHash('');
  }, [campaign.id, campaign.startsAt, campaign.endsAt, campaign.minimumParticipation, campaign.positiveVoteTarget, campaign.displayOrder, campaign.isPubliclyVisible, campaign.isEnabled, campaign.reviewReason, campaign.contractCampaignCreated]);
  const save = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    const min = minimum.trim() ? Number(minimum) : null;
    const positive = Number(target);
    const order = Number(displayOrder);
    if (!startsAt || !endsAt || new Date(startsAt) >= new Date(endsAt)) return setError('Campaign end must be later than its start.');
    if (min !== null && (!Number.isInteger(min) || min < 1)) return setError('Minimum participation must be a whole number above zero, or blank.');
    if (!Number.isInteger(positive) || positive < 1 || !Number.isInteger(order) || order < 0) return setError('Target must be a positive whole number and display order cannot be negative.');
    try {
      await update.mutateAsync({ campaignId: campaign.id, data: { startsAt: new Date(startsAt).toISOString(), endsAt: new Date(endsAt).toISOString(), minimumParticipation: min, positiveVoteTarget: positive, displayOrder: order, isEnabled: enabled, isPubliclyVisible: visible } });
      await Promise.all([refresh(), client.invalidateQueries({ queryKey: getGetPublicCommunityVotingCampaignQueryKey(campaign.id) })]);
      setFeedback('Admin controls saved.');
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Campaign controls could not be saved.'); }
  };
  const decide = async (decision: 'approve' | 'request_changes' | 'reject') => {
    setError('');
    try {
      await review.mutateAsync({ campaignId: campaign.id, data: { decision, reason: reason.trim() || null } });
      await Promise.all([refresh(), client.invalidateQueries({ queryKey: getGetPublicCommunityVotingCampaignQueryKey(campaign.id) })]);
      setFeedback(decision === 'approve' ? 'Approved for Admin-controlled publication.' : decision === 'reject' ? 'Campaign rejected.' : 'Changes requested from the owner.');
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Review decision could not be saved.'); }
  };
  const recordActivation = async () => {
    setError('');
    if (!/^0x[0-9a-fA-F]{64}$/.test(txHash.trim())) return setError('Enter the transaction hash for the externally configured campaign.');
    try {
      await activate.mutateAsync({ campaignId: campaign.id, data: { transactionHash: txHash.trim() } });
      await Promise.all([refresh(), client.invalidateQueries({ queryKey: getGetPublicCommunityVotingCampaignQueryKey(campaign.id) })]);
      setFeedback('Campaign activation transaction was recorded by the backend.');
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Activation could not be recorded.'); }
  };
  const configureOnChain = async () => {
    setError('');
    setFeedback('');
    if (!settingsReady || !contractAddress) return setError('Complete Testnet readiness and enable the integration first.');
    if (campaign.status !== 'approved' || !campaign.startsAt || !campaign.endsAt || campaign.minimumParticipation === null) {
      return setError('Approve the campaign and set its schedule and minimum participation first.');
    }
    const expectedStart = new Date(campaign.startsAt).getTime();
    const expectedEnd = new Date(campaign.endsAt).getTime();
    if (new Date(startsAt).getTime() !== expectedStart || new Date(endsAt).getTime() !== expectedEnd
      || Number(minimum) !== campaign.minimumParticipation || Number(target) !== campaign.positiveVoteTarget) {
      return setError('Save the approved campaign rules before configuring the contract.');
    }
    const injected = (window as Window & { ethereum?: Parameters<typeof custom>[0] }).ethereum;
    if (!injected) return setError('No injected EVM wallet was found. Connect the Admin signing wallet and try again.');
    setConfigurePending(true);
    try {
      const wallet = createWalletClient({ chain: bscTestnet, transport: custom(injected) });
      const [adminAddress] = await wallet.requestAddresses();
      if (!adminAddress) throw new Error('The Admin wallet did not provide an address.');
      if (await wallet.getChainId() !== 97) {
        try { await wallet.switchChain({ id: 97 }); }
        catch { throw new Error('Switch the Admin wallet to BNB Smart Chain Testnet (chain ID 97).'); }
      }
      if (await wallet.getChainId() !== 97) throw new Error('The Admin wallet is still not on BNB Smart Chain Testnet.');
      const hash = await wallet.writeContract({
        account: adminAddress,
        address: contractAddress as `0x${string}`,
        abi: communityVotingAbi,
        functionName: 'configureCampaign',
        args: [
          communityVotingCampaignIdToBytes32(campaign.id),
          BigInt(Math.floor(expectedStart / 1000)),
          BigInt(Math.floor(expectedEnd / 1000)),
          campaign.minimumParticipation,
          campaign.positiveVoteTarget,
          true,
        ],
      });
      setTxHash(hash);
      setFeedback('Configuration transaction submitted. Wait for backend finality verification, then record the transaction.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The campaign configuration transaction could not be submitted.');
    } finally {
      setConfigurePending(false);
    }
  };
  const pendingReview = campaign.status === 'review_pending';
  return <article className="rounded-2xl border border-border bg-card p-4 sm:p-5" data-testid={`admin-voting-campaign-${campaign.id}`}>
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><p className="font-mono text-[9px] uppercase tracking-[.13em] text-primary">{campaign.projectName} · listing {campaign.projectStatus.replace('_', ' ')}</p><h3 className="font-display mt-1 text-lg font-bold">{campaign.status.replace('_', ' ')}</h3><p className="mt-1 text-[10px] text-muted-foreground">Owner ID is server-side only; campaign ID {campaign.id}</p></div>
      <span className="rounded-full bg-secondary px-2.5 py-1 font-mono text-[9px] uppercase">{campaign.contractCampaignCreated ? 'Contract configured' : 'Contract pending'}</span>
    </div>
    <div className="mt-4 grid grid-cols-3 gap-2" data-testid={`admin-voting-totals-${campaign.id}`}>{[['Yes', campaign.yesVotes], ['No', campaign.noVotes], ['Total', campaign.totalVotes]].map(([label, amount]) => <div key={String(label)} className="rounded-lg bg-background p-2.5"><p className="font-mono text-[8px] uppercase text-muted-foreground">{label} confirmed</p><p className="mt-1 font-mono text-sm font-bold">{Number(amount).toLocaleString()}</p></div>)}</div>
    <p className="mt-3 rounded-lg border border-[#c9dbcd] bg-[#f2f7f2] p-3 text-[10px] leading-5 text-muted-foreground" data-testid={`recommendation-admin-${campaign.id}`}><strong className="text-foreground">Recommendation:</strong> {reasons[campaign.recommendation] ?? campaign.recommendation} Admin retains final project decision authority.</p>
    <form onSubmit={save} className="mt-4 grid gap-3 rounded-xl border border-border/70 bg-background/50 p-3 sm:grid-cols-2 lg:grid-cols-3" data-testid={`form-admin-voting-controls-${campaign.id}`}>
      <label className="text-[10px] font-semibold">Starts<input type="datetime-local" value={startsAt} onChange={(event) => setStartsAt(event.target.value)} className={inputClass} data-testid={`input-admin-voting-start-${campaign.id}`} /></label>
      <label className="text-[10px] font-semibold">Ends<input type="datetime-local" value={endsAt} onChange={(event) => setEndsAt(event.target.value)} className={inputClass} data-testid={`input-admin-voting-end-${campaign.id}`} /></label>
      <label className="text-[10px] font-semibold">Minimum participation<input type="number" min="1" value={minimum} onChange={(event) => setMinimum(event.target.value)} placeholder="Set minimum" className={inputClass} data-testid={`input-admin-voting-minimum-${campaign.id}`} /></label>
      <label className="text-[10px] font-semibold">Positive-vote target<input type="number" min="1" value={target} onChange={(event) => setTarget(event.target.value)} className={inputClass} data-testid={`input-admin-voting-target-${campaign.id}`} /></label>
      <label className="text-[10px] font-semibold">Display order<input type="number" min="0" value={displayOrder} onChange={(event) => setDisplayOrder(event.target.value)} className={inputClass} data-testid={`input-admin-voting-order-${campaign.id}`} /></label>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex min-h-9 items-center gap-2 text-[10px] font-semibold"><input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} className="accent-primary" data-testid={`checkbox-admin-voting-enabled-${campaign.id}`} />Enabled</label>
        <label className="flex min-h-9 items-center gap-2 text-[10px] font-semibold"><input type="checkbox" checked={visible} onChange={(event) => setVisible(event.target.checked)} className="accent-primary" data-testid={`checkbox-admin-voting-visible-${campaign.id}`} />Public</label>
      </div>
      <div className="sm:col-span-2 lg:col-span-3"><button type="submit" disabled={update.isPending} className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-primary px-3 text-xs font-bold text-primary-foreground disabled:opacity-50" data-testid={`button-save-admin-voting-${campaign.id}`}>{update.isPending ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}Save campaign controls</button></div>
    </form>
    {pendingReview && <section className="mt-3 rounded-xl border border-amber-200 bg-amber-50/60 p-3" data-testid={`review-voting-campaign-${campaign.id}`}>
      <label className="block text-[10px] font-semibold">Review note<textarea value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} className={`${inputClass} min-h-16 resize-y`} placeholder="Optional note to the owner" data-testid={`input-admin-voting-review-note-${campaign.id}`} /></label>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" onClick={() => void decide('approve')} disabled={review.isPending} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[#2d7665] px-3 text-xs font-bold text-white disabled:opacity-50" data-testid={`button-approve-voting-${campaign.id}`}><Check className="h-3.5 w-3.5" />Approve</button>
        <button type="button" onClick={() => void decide('request_changes')} disabled={review.isPending} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-amber-300 bg-card px-3 text-xs font-bold text-amber-900 disabled:opacity-50" data-testid={`button-request-voting-changes-${campaign.id}`}>Request changes</button>
        <button type="button" onClick={() => void decide('reject')} disabled={review.isPending} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-destructive/30 bg-card px-3 text-xs font-bold text-destructive disabled:opacity-50" data-testid={`button-reject-voting-${campaign.id}`}><CircleX className="h-3.5 w-3.5" />Reject</button>
      </div>
    </section>}
     {campaign.status === 'approved' && !campaign.contractCampaignCreated && <section className="mt-3 rounded-xl border border-border bg-background/60 p-3" data-testid={`activation-voting-campaign-${campaign.id}`}><p className="text-[10px] leading-5 text-muted-foreground">Configure this approved campaign on the existing BNB Testnet contract with the Admin wallet. This action sends a contract transaction and does not deploy a contract.</p><div className="mt-2 flex flex-wrap gap-2"><button type="button" onClick={() => void configureOnChain()} disabled={!settingsReady || !contractAddress || activate.isPending || configurePending} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-bold text-primary-foreground disabled:opacity-50" data-testid={`button-configure-voting-onchain-${campaign.id}`}>{configurePending ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />}Configure on Testnet</button><input value={txHash} onChange={(event) => setTxHash(event.target.value)} className="min-w-0 flex-1 rounded-lg border border-input bg-card px-3 py-2 font-mono text-[10px]" placeholder="Transaction hash" aria-label="Campaign activation transaction hash" data-testid={`input-admin-voting-activation-hash-${campaign.id}`} /><button type="button" onClick={() => void recordActivation()} disabled={!settingsReady || activate.isPending || !txHash} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-bold disabled:opacity-50" data-testid={`button-record-voting-activation-${campaign.id}`}>{activate.isPending ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />}Verify finalized setup</button></div></section>}
    {(feedback || error) && <p role={error ? 'alert' : 'status'} className={`mt-3 text-[10px] ${error ? 'text-destructive' : 'text-primary'}`} data-testid={`feedback-admin-voting-${campaign.id}`}>{error || feedback}</p>}
  </article>;
}

export default function AdminCommunityVoting() {
  const client = useQueryClient();
  const list = useListAdminCommunityVotingCampaigns({ query: { queryKey: getListAdminCommunityVotingCampaignsQueryKey(), staleTime: 10_000 } });
  const settings = useGetAdminCommunityVotingSettings({ query: { queryKey: getGetAdminCommunityVotingSettingsQueryKey(), staleTime: 10_000 } });
  const refresh = async () => Promise.all([
    client.invalidateQueries({ queryKey: getListAdminCommunityVotingCampaignsQueryKey() }),
    client.invalidateQueries({ queryKey: getListPublicCommunityVotingCampaignsQueryKey() }),
    client.invalidateQueries({ queryKey: getGetAdminCommunityVotingSettingsQueryKey() }),
  ]);
  const items = list.data?.items ?? [];
  return <section className="space-y-5" data-testid="admin-community-voting">
    <header className="rounded-2xl bg-[#183c3d] p-5 text-[#f4f5ed] sm:p-7"><p className="font-mono text-[9px] uppercase tracking-[.17em] text-[#bddbc2]">Admin · community governance</p><h1 className="font-display mt-2 text-2xl font-bold sm:text-3xl">Community voting control room</h1><p className="mt-2 max-w-3xl text-xs leading-5 text-[#cad9cf]">Review owner-submitted ballots, set participation rails and publication controls, and make the final listing decision. Every vote total shown below is confirmed aggregate data.</p></header>
    <SettingsPanel />
    <section aria-labelledby="admin-voting-queue-heading">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3"><div><p className="font-mono text-[9px] uppercase tracking-[.14em] text-primary">Campaign governance</p><h2 id="admin-voting-queue-heading" className="font-display mt-1 text-xl font-bold">Drafts &amp; active ballots</h2></div><button type="button" onClick={() => void list.refetch()} className="min-h-9 rounded-lg border border-border bg-card px-3 text-xs font-semibold hover:bg-secondary" data-testid="button-refresh-voting-admin">Refresh queue</button></div>
      {list.isLoading ? <div role="status" className="grid gap-3"><div className="skeleton h-44 rounded-2xl" /><div className="skeleton h-44 rounded-2xl" /></div>
        : list.isError ? <div role="alert" className="rounded-xl border border-destructive/20 bg-destructive/5 p-4 text-xs text-destructive" data-testid="alert-voting-admin-list">Admin campaigns could not be loaded. <button type="button" onClick={() => void list.refetch()} className="underline">Retry</button></div>
           : items.length ? <div className="space-y-3">{items.map((campaign) => <CampaignControls key={campaign.id} campaign={campaign} settingsReady={Boolean(settings.data?.ready && settings.data.isEnabled)} contractAddress={settings.data?.contractAddress ?? null} refresh={refresh} />)}</div>
            : <div className="rounded-2xl border border-dashed border-border bg-card px-5 py-12 text-center" data-testid="empty-admin-voting"><p className="font-display text-lg font-bold">No voting drafts in the queue</p><p className="mt-1 text-xs text-muted-foreground">Owner-submitted drafts will appear here for review.</p></div>}
    </section>
  </section>;
}
