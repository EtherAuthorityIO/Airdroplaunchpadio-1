import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  useCreateCommunityVotingWalletChallenge,
  getGetMyCommunityVotingCampaignQueryKey,
  useRecordCommunityVotingGasApproval,
  useRecordCommunityVotingRewardReturn,
  useRecordCommunityVotingGasTopUp,
  useGetMyCommunityVotingCampaign,
  useSubmitMyCommunityVotingCampaign,
  useUpdateMyCommunityVotingCampaign,
  useVerifyCommunityVotingWallet,
} from '@workspace/api-client-react';
import { ArrowUpRight, CircleAlert, Coins, LoaderCircle, Save, ShieldCheck } from 'lucide-react';
import { createPublicClient, createWalletClient, custom, formatEther, formatUnits } from 'viem';
import { bscTestnet } from 'viem/chains';
import {
  communityVotingAbi,
  communityVotingCampaignIdToBytes32,
  communityVotingTokenAbi,
} from '@workspace/community-voting-contract';

const control = 'mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15';

export function CommunityVotingOwner({ projectId, locked = false }: { projectId: string; locked?: boolean }) {
  const client = useQueryClient();
  const key = getGetMyCommunityVotingCampaignQueryKey(projectId);
  const query = useGetMyCommunityVotingCampaign(projectId, { query: { queryKey: key, staleTime: 15_000 } });
  const update = useUpdateMyCommunityVotingCampaign();
  const submit = useSubmitMyCommunityVotingCampaign();
  const createWalletChallenge = useCreateCommunityVotingWalletChallenge();
  const verifyWallet = useVerifyCommunityVotingWallet();
  const recordTopUp = useRecordCommunityVotingGasTopUp();
  const recordApproval = useRecordCommunityVotingGasApproval();
  const recordRewardReturn = useRecordCommunityVotingRewardReturn();
  const [rewardAllocation, setRewardAllocation] = useState('');
  const [rewardPerVote, setRewardPerVote] = useState('');
  const [gasWalletAddress, setGasWalletAddress] = useState('');
  const [topUpHash, setTopUpHash] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    if (!query.data) return;
    const { campaign } = query.data;
    setRewardAllocation(campaign.rewardAllocation);
    setRewardPerVote(campaign.rewardPerVote);
  }, [query.data]);
  const campaign = query.data?.campaign;
  const gasAccount = campaign?.gasAccount;
  const save = async () => {
    setError('');
    if (!rewardAllocation.trim() || !rewardPerVote.trim()) {
      setError('Enter the total E-Voting reward allocation and the amount earned per vote.');
      return;
    }
    try {
      await update.mutateAsync({ projectId, data: { rewardAllocation: rewardAllocation.trim(), rewardPerVote: rewardPerVote.trim() } });
      await client.invalidateQueries({ queryKey: key });
      setMessage('Voting draft saved. It remains private until Admin review and publication.');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'The voting draft could not be saved.'); }
  };
  const sendForReview = async () => {
    setError('');
    try {
      if (!rewardAllocation.trim() || !rewardPerVote.trim()) {
        setError('Set and save both reward values before requesting review.');
        return;
      }
      await update.mutateAsync({ projectId, data: { rewardAllocation: rewardAllocation.trim(), rewardPerVote: rewardPerVote.trim() } });
      await submit.mutateAsync({ projectId });
      await client.invalidateQueries({ queryKey: key });
      setMessage('Voting draft submitted for Admin review. Owners cannot approve or publish the campaign.');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not submit this voting draft.'); }
  };
  const registerGasWallet = async () => {
    setError('');
    try {
      const requestedAddress = gasWalletAddress.trim();
      if (!/^0x[0-9a-fA-F]{40}$/.test(requestedAddress)) throw new Error('Enter a valid BNB Testnet wallet address.');
      const injected = (window as Window & { ethereum?: Parameters<typeof custom>[0] }).ethereum;
      if (!injected) throw new Error('No injected EVM wallet was found. Connect the owner wallet and try again.');
      const wallet = createWalletClient({ chain: bscTestnet, transport: custom(injected) });
      const [connectedAddress] = await wallet.requestAddresses();
      if (!connectedAddress || connectedAddress.toLowerCase() !== requestedAddress.toLowerCase()) {
        throw new Error('Connect the same wallet address that you entered for this project.');
      }
      if (await wallet.getChainId() !== 97) {
        try { await wallet.switchChain({ id: 97 }); }
        catch { throw new Error('Switch your wallet to BNB Smart Chain Testnet (chain ID 97).'); }
      }
      const challenge = await createWalletChallenge.mutateAsync({
        data: { walletAddress: connectedAddress, purpose: 'gas_account', projectId },
      });
      const signature = await wallet.signMessage({ account: connectedAddress, message: challenge.message });
      await verifyWallet.mutateAsync({ data: { challengeId: challenge.challengeId, signature } });
      await client.invalidateQueries({ queryKey: key });
      setMessage('The project gas wallet was verified. Its balance is read from BNB Smart Chain Testnet.');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'The project gas wallet could not be verified.'); }
  };
  const submitTopUp = async () => {
    setError('');
    try {
      await recordTopUp.mutateAsync({ projectId, data: { transactionHash: topUpHash.trim() } });
      setTopUpHash('');
      await client.invalidateQueries({ queryKey: key });
      setMessage('The finalized Testnet top-up was verified and added to the project gas history.');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'The gas top-up could not be verified.'); }
  };
  const approveRewardPool = async () => {
    setError('');
    const funding = gasAccount;
    if (!funding?.rewardTokenAddress || !funding.votingContractAddress || !funding.rewardAllocationRaw) {
      return setError('The verified Testnet token and version 3 voting contract are not ready for approval.');
    }
    if (funding.fundingStatus !== 'approval_required') {
      return setError(`Token approval is blocked: ${funding.fundingStatus.replaceAll('_', ' ')}.`);
    }
    const injected = (window as Window & { ethereum?: Parameters<typeof custom>[0] }).ethereum;
    if (!injected) return setError('No injected EVM wallet was found. Connect the verified project gas wallet.');
    try {
      const wallet = createWalletClient({ chain: bscTestnet, transport: custom(injected) });
      const [connectedAddress] = await wallet.requestAddresses();
      if (!connectedAddress || connectedAddress.toLowerCase() !== funding.walletAddress.toLowerCase()) {
        throw new Error('Connect the same wallet as the verified project gas wallet.');
      }
      if (await wallet.getChainId() !== 97) {
        try { await wallet.switchChain({ id: 97 }); }
        catch { throw new Error('Switch the project gas wallet to BNB Smart Chain Testnet (chain ID 97).'); }
      }
      if (await wallet.getChainId() !== 97) throw new Error('The project gas wallet is still not on BNB Smart Chain Testnet.');
      const publicClient = createPublicClient({ chain: bscTestnet, transport: custom(injected) });
      const allowance = BigInt(funding.rewardTokenAllowanceRaw ?? '0');
      const required = BigInt(funding.rewardAllocationRaw);
      const amount = allowance > 0n && allowance < required ? 0n : required;
      const hash = await wallet.writeContract({
        account: connectedAddress,
        address: funding.rewardTokenAddress as `0x${string}`,
        abi: communityVotingTokenAbi,
        functionName: 'approve',
        args: [funding.votingContractAddress as `0x${string}`, amount],
      });
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      if (receipt.status !== 'success') throw new Error('The token approval transaction reverted on BNB Testnet.');
      await recordApproval.mutateAsync({ projectId, data: { transactionHash: hash } });
      await client.invalidateQueries({ queryKey: key });
      setMessage(amount === 0n
        ? 'The previous token allowance was reset. Review the refreshed gas estimate, then approve the exact allocation.'
        : 'The exact reward allocation approval was finalized and recorded. Admin can now review the funded campaign.');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Token approval could not be verified.'); }
  };
  const returnUnusedReward = async () => {
    setError('');
    if (!gasAccount?.canReturnRewardRemainder || !gasAccount.votingContractAddress) {
      return setError('No verified unused reward remainder is available to return.');
    }
    if (!window.confirm('Return the unused E-Voting token remainder from this closed BNB Testnet campaign to the verified owner wallet? This requires an owner-signed Testnet transaction.')) return;
    const injected = (window as Window & { ethereum?: Parameters<typeof custom>[0] }).ethereum;
    if (!injected) return setError('No injected EVM wallet was found. Connect the verified project gas wallet.');
    try {
      const wallet = createWalletClient({ chain: bscTestnet, transport: custom(injected) });
      const [connectedAddress] = await wallet.requestAddresses();
      if (!connectedAddress || connectedAddress.toLowerCase() !== gasAccount.walletAddress.toLowerCase()) {
        throw new Error('Connect the verified project gas wallet to return the reward remainder.');
      }
      if (await wallet.getChainId() !== 97) {
        try { await wallet.switchChain({ id: 97 }); }
        catch { throw new Error('Switch the project gas wallet to BNB Smart Chain Testnet (chain ID 97).'); }
      }
      if (await wallet.getChainId() !== 97) throw new Error('The project gas wallet is still not on BNB Smart Chain Testnet.');
      const publicClient = createPublicClient({ chain: bscTestnet, transport: custom(injected) });
      const hash = await wallet.writeContract({
        account: connectedAddress,
        address: gasAccount.votingContractAddress as `0x${string}`,
        abi: communityVotingAbi,
        functionName: 'withdrawUnusedReward',
        args: [communityVotingCampaignIdToBytes32(campaign?.id ?? '')],
      });
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      if (receipt.status !== 'success') throw new Error('The reward-return transaction reverted on BNB Testnet.');
      await recordRewardReturn.mutateAsync({ projectId, data: { transactionHash: hash } });
      await client.invalidateQueries({ queryKey: key });
      setMessage('The unused reward remainder was returned to the verified owner wallet and recorded.');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'The reward remainder could not be returned.'); }
  };
  return <section className="mt-5 rounded-2xl border border-[#c9dbcd] bg-[#f4f8f3] p-4 sm:p-5" data-testid={`owner-voting-draft-${projectId}`}>
     <div className="flex items-start gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#e0eee3] text-primary"><Coins className="h-5 w-5" /></span><div><p className="font-mono text-[9px] uppercase tracking-[.15em] text-primary">Separate E-Voting reward pool</p><h4 className="font-display mt-1 text-lg font-bold">Set a reward allocation</h4><p className="mt-1 text-xs leading-5 text-muted-foreground">Set the total token allocation and the amount per vote. The maximum rewarded votes are calculated exactly from those values. Voting ends after 72 hours or stops earlier if the allocation is exhausted. This pool does not change ordinary project tasks.</p></div></div>
     {locked && <p role="status" className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">This project is locked by Admin. The voting draft is read-only until the lock is removed.</p>}
    {query.isLoading ? <div role="status" className="mt-4 space-y-2"><div className="skeleton h-5 w-1/3 rounded" /><div className="skeleton h-20 rounded-xl" /></div>
      : query.isError || !query.data ? <div role="alert" className="mt-4 rounded-lg border border-destructive/20 bg-destructive/5 p-3 text-xs text-destructive" data-testid="alert-owner-voting-load">Linked voting draft is unavailable. <button type="button" onClick={() => void query.refetch()} className="underline" data-testid="button-retry-owner-voting">Retry</button></div>
        : <>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-3 py-2.5"><div><p className="text-xs font-bold">{campaign?.projectName}</p><p className="mt-1 font-mono text-[9px] uppercase text-muted-foreground">Status · {campaign?.status.replace('_', ' ')}</p></div><span className={`rounded-full px-2.5 py-1 font-mono text-[9px] uppercase ${campaign?.status === 'approved' ? 'bg-[#e3f2e7] text-[#286f55]' : 'bg-muted text-muted-foreground'}`} data-testid={`status-owner-voting-${projectId}`}>{campaign?.status.replace('_', ' ')}</span></div>
          {campaign?.reviewReason && <p className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs leading-5 text-amber-950" data-testid="text-owner-voting-review-note">Admin note: {campaign.reviewReason}</p>}
            <div className="mt-4 grid gap-3 sm:grid-cols-2" data-testid="form-owner-voting-draft" onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault(); }}>
             <label className="text-xs font-semibold sm:col-span-2">Reward token<input value={campaign?.rewardTokenSymbol ?? ''} readOnly className={`${control} bg-muted`} aria-label="Project reward token" /></label>
              <label className="text-xs font-semibold">Total E-Voting allocation<input inputMode="decimal" value={rewardAllocation} onChange={(event) => setRewardAllocation(event.target.value)} className={control} placeholder="e.g. 1000" disabled={locked} data-testid="input-owner-voting-allocation" /></label>
              <label className="text-xs font-semibold">Reward per vote<input inputMode="decimal" value={rewardPerVote} onChange={(event) => setRewardPerVote(event.target.value)} className={control} placeholder="e.g. 1" disabled={locked} data-testid="input-owner-voting-per-vote" /></label>
             <p className="text-[10px] leading-5 text-muted-foreground sm:col-span-2">Maximum rewarded votes: {campaign?.maxRewardedVotes?.toLocaleString() ?? 'Set reward values'} · Start time is set by Admin activation. No more votes are accepted after the pool is exhausted.</p>
              <div className="sm:col-span-2"><p className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-[10px] leading-5 text-amber-950"><ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-800" />Every valid YES or NO voter receives this exact token amount. The pool is held by the verified version 3 Testnet contract after Admin activation. It remains separate from campaign tasks; no tokens move until you approve and Admin activates it.</p></div>
            {error && <p role="alert" className="sm:col-span-2 rounded-lg border border-destructive/20 bg-destructive/5 p-2.5 text-xs text-destructive" data-testid="alert-owner-voting-form"><CircleAlert className="mr-1 inline h-3.5 w-3.5" />{error}</p>}
            {message && <p role="status" className="sm:col-span-2 rounded-lg border border-primary/20 bg-primary/[.04] p-2.5 text-xs text-primary" data-testid="status-owner-voting-feedback">{message}</p>}
            <div className="flex flex-wrap gap-2 sm:col-span-2">
              <button type="button" onClick={() => void save()} disabled={locked || update.isPending || submit.isPending || !['draft', 'changes_requested'].includes(campaign?.status ?? '')} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border bg-card px-3.5 text-xs font-bold transition hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50" data-testid="button-save-owner-voting"><Save className="h-4 w-4" />{update.isPending ? 'Saving…' : 'Save draft'}</button>
              <button type="button" onClick={() => void sendForReview()} disabled={locked || update.isPending || submit.isPending || !['draft', 'changes_requested'].includes(campaign?.status ?? '') || campaign?.gasAccount?.fundingStatus !== 'ready'} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-3.5 text-xs font-bold text-primary-foreground transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50" data-testid="button-submit-owner-voting">{submit.isPending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <ArrowUpRight className="h-4 w-4" />}{submit.isPending ? 'Submitting…' : 'Submit for Admin review'}</button>
            </div>
            <section className="mt-4 rounded-xl border border-border bg-card p-3 sm:col-span-2" data-testid="owner-voting-gas-account">
              <div className="flex items-start gap-2"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" /><div><h5 className="text-xs font-bold">Project gas account · BNB Testnet only</h5><p className="mt-1 text-[10px] leading-5 text-muted-foreground">Use a wallet controlled by the project owner and keep it dedicated to this project. The app reads its live balance and records verified top-ups and vote transaction gas. Voters still sign and pay their own vote gas; the app never holds or transfers BNB.</p></div></div>
              {!gasAccount ? <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                <input value={gasWalletAddress} onChange={(event) => setGasWalletAddress(event.target.value)} className={control} placeholder="0x… owner-controlled gas wallet" aria-label="Project gas wallet address" disabled={locked} data-testid="input-owner-voting-gas-wallet" />
                <button type="button" onClick={() => void registerGasWallet()} disabled={locked || createWalletChallenge.isPending || verifyWallet.isPending} className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-primary px-3 text-xs font-bold text-primary-foreground disabled:opacity-50" data-testid="button-verify-owner-voting-gas-wallet">{createWalletChallenge.isPending || verifyWallet.isPending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}Verify wallet</button>
              </div> : <>
                <div className="mt-3 grid gap-2 sm:grid-cols-4">
                  <div className="rounded-lg bg-background p-2.5"><p className="text-[9px] text-muted-foreground">Verified project gas wallet</p><p className="mt-1 break-all font-mono text-[10px] font-semibold">{gasAccount.walletAddress}</p></div>
                  <div className="rounded-lg bg-background p-2.5"><p className="text-[9px] text-muted-foreground">Available BNB</p><p className="mt-1 font-mono text-xs font-semibold">{gasAccount.balanceWei === null ? 'Balance unavailable' : `${formatEther(BigInt(gasAccount.balanceWei))} BNB`}</p><p className="mt-1 text-[9px] capitalize text-muted-foreground">{gasAccount.balanceStatus.replace('_', ' ')}{gasAccount.lastCheckedAt ? ` · checked ${new Date(gasAccount.lastCheckedAt).toLocaleString()}` : ''}</p></div>
                  <div className="rounded-lg bg-background p-2.5"><p className="text-[9px] text-muted-foreground">Verified top-ups · tracked gas</p><p className="mt-1 font-mono text-xs font-semibold">{formatEther(BigInt(gasAccount.totalReceivedWei))} · {formatEther(BigInt(gasAccount.totalGasSpentWei))} BNB</p><p className="mt-1 text-[9px] text-muted-foreground">Received · network fees recorded</p></div>
                  <div className="rounded-lg bg-background p-2.5"><p className="text-[9px] text-muted-foreground">Reward token balance</p><p className="mt-1 font-mono text-xs font-semibold">{gasAccount.rewardTokenBalanceRaw === null || gasAccount.rewardTokenDecimals === null ? 'Not verified' : formatUnits(BigInt(gasAccount.rewardTokenBalanceRaw), gasAccount.rewardTokenDecimals)}</p><p className="mt-1 text-[9px] text-muted-foreground">{campaign?.rewardTokenSymbol} · required {campaign?.rewardAllocation}</p></div>
                </div>
                <div className={`mt-3 rounded-lg border p-2.5 text-[10px] leading-5 ${gasAccount.fundingStatus === 'ready' || gasAccount.fundingStatus === 'escrowed' ? 'border-primary/20 bg-primary/[.04] text-primary' : 'border-amber-300 bg-amber-50 text-amber-950'}`} data-testid="status-owner-voting-funding">
                  <strong>Reward funding · {gasAccount.fundingStatus.replaceAll('_', ' ')}.</strong>{' '}
                  {gasAccount.fundingStatus === 'ready' && 'Exact allocation approved. This draft can be submitted for Admin review.'}
                  {gasAccount.fundingStatus === 'escrowed' && 'Exact allocation was verified in the voting contract. Admin controls activation and publication.'}
                  {gasAccount.fundingStatus === 'approval_required' && `Approve the exact pool from this owner wallet. Estimated approval gas: ${gasAccount.approvalGasEstimateWei === null ? 'unavailable' : `${formatEther(BigInt(gasAccount.approvalGasEstimateWei))} BNB`}.`}
                  {gasAccount.fundingStatus === 'insufficient_tokens' && 'Transfer the full token allocation to this verified owner wallet before requesting Admin review.'}
                  {gasAccount.fundingStatus === 'insufficient_native_gas' && `The owner wallet needs at least ${gasAccount.approvalGasEstimateWei === null ? 'the estimated approval gas' : `${formatEther(BigInt(gasAccount.approvalGasEstimateWei))} BNB`} for token approval. Add Testnet BNB before continuing.`}
                  {gasAccount.fundingStatus === 'not_configured' && 'A deployed, verified version 3 BNB Testnet voting contract and project token are required before approval.'}
                  {gasAccount.fundingStatus === 'read_failed' && 'The Testnet RPC could not verify token balance, decimals, allowance, or approval gas. Approval and submission stay blocked.'}
                </div>
                {gasAccount.canReturnRewardRemainder && gasAccount.remainingRewardRaw !== null && gasAccount.rewardTokenDecimals !== null && <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/20 bg-primary/[.04] p-2.5 text-[10px]" data-testid="owner-voting-unused-reward">
                  <p>Closed campaign remainder: <strong>{formatUnits(BigInt(gasAccount.remainingRewardRaw), gasAccount.rewardTokenDecimals)} {campaign?.rewardTokenSymbol}</strong>. It can be returned to the verified owner wallet.</p>
                  <button type="button" onClick={() => void returnUnusedReward()} disabled={locked || recordRewardReturn.isPending} className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-primary px-3 text-[10px] font-bold text-primary-foreground disabled:opacity-50" data-testid="button-return-owner-voting-reward">{recordRewardReturn.isPending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Coins className="h-4 w-4" />}Return unused reward</button>
                </div>}
                {gasAccount.fundingStatus === 'approval_required' && <button type="button" onClick={() => void approveRewardPool()} disabled={locked || recordApproval.isPending} className="mt-2 inline-flex min-h-9 items-center gap-2 rounded-lg border border-border bg-card px-3 text-[10px] font-bold disabled:opacity-50" data-testid="button-approve-owner-voting-reward">{recordApproval.isPending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}{BigInt(gasAccount.rewardTokenAllowanceRaw ?? '0') > 0n && BigInt(gasAccount.rewardTokenAllowanceRaw ?? '0') < BigInt(gasAccount.rewardAllocationRaw ?? '0') ? 'Reset previous token approval' : 'Approve exact reward allocation'}</button>}
                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                  <input value={topUpHash} onChange={(event) => setTopUpHash(event.target.value)} className={control} placeholder="Finalized BNB Testnet top-up transaction hash" aria-label="Gas top-up transaction hash" disabled={locked} data-testid="input-owner-voting-gas-topup-hash" />
                  <button type="button" onClick={() => void submitTopUp()} disabled={locked || !topUpHash.trim() || recordTopUp.isPending} className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-lg border border-border px-3 text-xs font-bold disabled:opacity-50" data-testid="button-record-owner-voting-gas-topup">{recordTopUp.isPending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Coins className="h-4 w-4" />}Verify top-up</button>
                </div>
                <div className="mt-3 overflow-x-auto">
                   <table className="w-full text-left text-[9px]" data-testid="table-owner-voting-gas-history"><thead><tr className="border-b border-border text-muted-foreground"><th className="p-2">Activity</th><th className="p-2">Wallet</th><th className="p-2">BNB value (wei)</th><th className="p-2">Token amount (raw)</th><th className="p-2">Transaction</th></tr></thead><tbody>{gasAccount.transactions.map((transaction) => <tr className="border-b border-border/50" key={transaction.id}><td className="p-2 capitalize">{transaction.kind.replace('_', ' ')}</td><td className="p-2 font-mono">{transaction.walletAddress}</td><td className="p-2 font-mono">{transaction.nativeAmountWei}</td><td className="p-2 font-mono">{transaction.tokenAmountRaw ?? '—'}</td><td className="p-2 font-mono">{transaction.transactionHash}</td></tr>)}</tbody></table>
                  {!gasAccount.transactions.length && <p className="p-2 text-[9px] text-muted-foreground">No verified gas transactions have been recorded.</p>}
                </div>
              </>}
            </section>
            </div>
        </>}
  </section>;
}
