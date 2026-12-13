import { useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getGetAdminProjectPaymentProofUrlQueryKey,
  getGetAdminProjectPricingQueryKey,
  getListAdminProjectPaymentsQueryKey,
  useCreateAdminProjectPaymentMethod,
  useGetAdminProjectPaymentProofUrl,
  useGetAdminProjectPricing,
  useGetBlockchainNetworks,
  useListAdminProjectPayments,
  useSetAdminProjectPlanPaymentAmount,
  useUpdateAdminProjectPaymentMethod,
  useUpdateAdminProjectPricingPlan,
  useVerifyAdminProjectPayment,
} from '@workspace/api-client-react';
import type { AdminProjectPaymentRecord, AdminProjectPaymentMethod, AdminProjectPricingPlan, ProjectPaymentMethodInput } from '@workspace/api-client-react';

const box = 'rounded-2xl border border-card-border bg-card shadow-sm';
const input = 'min-h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15';
const label = 'grid gap-1.5 text-xs font-semibold text-muted-foreground';
const amountKey = (planNumber: number, methodId: string) => `${planNumber}:${methodId}`;
const emptyMethod: ProjectPaymentMethodInput = {
  label: '',
  networkId: '',
  currencySymbol: '',
  assetType: 'native',
  tokenContractAddress: null,
  tokenDecimals: 18,
  receivingAddress: '',
  instructions: null,
  isActive: false,
};
const statusTone = (status: string) => ({
  submitted: 'bg-amber-50 text-amber-900',
  manual_review: 'bg-orange-100 text-orange-900',
  confirmed: 'bg-emerald-50 text-emerald-900',
  rejected: 'bg-rose-50 text-rose-900',
}[status] ?? 'bg-secondary text-secondary-foreground');

function PaymentProof({ paymentId }: { paymentId: string }) {
  const proof = useGetAdminProjectPaymentProofUrl(paymentId, { query: { enabled: Boolean(paymentId), queryKey: getGetAdminProjectPaymentProofUrlQueryKey(paymentId) } });
  return proof.isPending
    ? <div role="status" className="skeleton h-10 rounded-lg" />
    : proof.isError
      ? <p role="alert" className="text-xs text-destructive">Private proof link could not be loaded. <button type="button" onClick={() => void proof.refetch()} className="underline">Retry</button></p>
      : <a href={proof.data.url} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center rounded-lg border border-border px-3 text-xs font-semibold text-primary hover:bg-secondary">Open private PDF proof</a>;
}

export default function AdminProjectPricingPayments() {
  const client = useQueryClient();
  const pricing = useGetAdminProjectPricing({ query: { queryKey: getGetAdminProjectPricingQueryKey() } });
  const networks = useGetBlockchainNetworks();
  const payments = useListAdminProjectPayments({ query: { queryKey: getListAdminProjectPaymentsQueryKey(), refetchOnMount: 'always', staleTime: 30_000 } });
  const updatePlan = useUpdateAdminProjectPricingPlan();
  const createMethod = useCreateAdminProjectPaymentMethod();
  const updateMethod = useUpdateAdminProjectPaymentMethod();
  const setAmount = useSetAdminProjectPlanPaymentAmount();
  const verify = useVerifyAdminProjectPayment();
  const [planDrafts, setPlanDrafts] = useState<Record<number, AdminProjectPricingPlan>>({});
  const [methodDraft, setMethodDraft] = useState<ProjectPaymentMethodInput>(emptyMethod);
  const [editingMethodId, setEditingMethodId] = useState<string | null>(null);
  const [amountDrafts, setAmountDrafts] = useState<Record<string, string>>({});
  const [selectedPaymentId, setSelectedPaymentId] = useState('');
  const [decision, setDecision] = useState<'confirm' | 'reject'>('confirm');
  const [auditReason, setAuditReason] = useState('');
  const [feedback, setFeedback] = useState('');

  const plans = useMemo(() => Array.from({ length: 6 }, (_, index) => {
    const number = index + 1;
    return pricing.data?.plans.find((plan) => plan.planNumber === number)
      ?? { planNumber: number, name: '', description: null, priceUsd: null, isActive: false, displayOrder: index };
  }), [pricing.data?.plans]);
  const methods = pricing.data?.paymentMethods ?? [];
  const queue = payments.data?.items ?? [];
  const selectedPayment = queue.find((payment) => payment.id === selectedPaymentId) ?? null;
  const pendingCount = queue.filter((payment) => payment.status === 'submitted' || payment.status === 'manual_review').length;

  useEffect(() => {
    setPlanDrafts(Object.fromEntries(plans.map((plan) => [plan.planNumber, { ...plan }])));
  }, [plans]);
  useEffect(() => {
    const next: Record<string, string> = {};
    for (const amount of pricing.data?.amounts ?? []) next[amountKey(amount.planNumber, amount.paymentMethodId)] = amount.tokenAmount;
    setAmountDrafts(next);
  }, [pricing.data?.amounts]);
  useEffect(() => {
    if (!selectedPaymentId && queue.length) setSelectedPaymentId(queue[0].id);
    else if (selectedPaymentId && !queue.some((payment) => payment.id === selectedPaymentId)) setSelectedPaymentId(queue[0]?.id ?? '');
  }, [queue, selectedPaymentId]);

  const refreshPricing = async () => client.invalidateQueries({ queryKey: getGetAdminProjectPricingQueryKey() });
  const refreshPayments = async () => client.invalidateQueries({ queryKey: getListAdminProjectPaymentsQueryKey() });
  const savePlan = async (planNumber: number) => {
    const plan = planDrafts[planNumber];
    if (!plan?.name.trim()) { setFeedback(`Plan ${planNumber} needs a name.`); return; }
    if (plan.isActive && (!plan.priceUsd || !/^\d{1,10}(?:\.\d{1,2})?$/.test(plan.priceUsd))) { setFeedback(`Plan ${planNumber} needs an exact USD price before activation.`); return; }
    try {
      await updatePlan.mutateAsync({ planNumber, data: { name: plan.name.trim(), description: plan.description?.trim() || null, priceUsd: plan.priceUsd || null, isActive: plan.isActive, displayOrder: Number(plan.displayOrder) } });
      await refreshPricing();
      setFeedback(`Plan ${planNumber} saved.`);
    } catch { setFeedback(`Plan ${planNumber} could not be saved. Check the fields and retry.`); }
  };
  const saveMethod = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!methodDraft.label.trim() || !methodDraft.networkId || !methodDraft.currencySymbol.trim() || !methodDraft.receivingAddress.trim()) {
      setFeedback('Complete the payment method label, network, currency symbol, and receiving address.');
      return;
    }
    try {
      if (editingMethodId) await updateMethod.mutateAsync({ methodId: editingMethodId, data: methodDraft });
      else await createMethod.mutateAsync({ data: methodDraft });
      setMethodDraft(emptyMethod);
      setEditingMethodId(null);
      await refreshPricing();
      setFeedback('Payment method saved.');
    } catch { setFeedback('Payment method could not be saved. Check the network and address details, then retry.'); }
  };
  const editMethod = (method: AdminProjectPaymentMethod) => {
    setEditingMethodId(method.id);
    setMethodDraft({
      label: method.label, networkId: method.networkId, currencySymbol: method.currencySymbol,
      assetType: method.assetType, tokenContractAddress: method.tokenContractAddress, tokenDecimals: method.tokenDecimals,
      receivingAddress: method.receivingAddress, instructions: method.instructions, isActive: method.isActive,
    });
  };
  const saveAmount = async (planNumber: number, methodId: string) => {
    const tokenAmount = amountDrafts[amountKey(planNumber, methodId)] ?? '';
    if (!/^\d+(?:\.\d{1,36})?$/.test(tokenAmount) || /^0+(?:\.0+)?$/.test(tokenAmount)) { setFeedback('Enter a positive exact token amount with up to 36 decimals.'); return; }
    try {
      await setAmount.mutateAsync({ planNumber, methodId, data: { tokenAmount } });
      await refreshPricing();
      setFeedback(`Exact amount saved for Plan ${planNumber}.`);
    } catch { setFeedback('The plan and payment method amount could not be saved. Retry after checking the value.'); }
  };
  const reviewPayment = async () => {
    if (!selectedPayment || !auditReason.trim()) return;
    try {
      const result = await verify.mutateAsync({ paymentId: selectedPayment.id, data: { decision, reason: auditReason.trim() } });
      setAuditReason('');
      setFeedback(result.status === 'confirmed'
        ? `Payment confirmed via ${result.verificationType === 'chain' ? 'live chain verification' : 'manual review'}.`
        : result.status === 'rejected'
          ? `Payment rejected: ${result.verificationReason ?? 'No reason was returned.'}`
          : `Payment remains ${result.status.replace('_', ' ')}; the queue has been refreshed.`);
      await refreshPayments();
    } catch { setFeedback('Verification was not recorded. The payment remains in the queue; retry after reviewing the response.'); }
  };

  return <main className="mt-8 space-y-5" data-testid="admin-project-pricing-payments">
    <header className="rounded-2xl bg-[#173f45] p-6 text-[#f3f4e8] sm:p-8">
      <p className="font-mono text-[10px] uppercase tracking-[.18em] text-[#b5d7c8]">Admin / Project Desk</p>
      <h1 className="font-display mt-2 text-3xl font-bold">Plans & payment review</h1>
      <p className="mt-2 max-w-3xl text-sm leading-6 text-[#d1e1d9]">Set the six USD plan records, configure payment destinations, map exact token amounts, then audit each submitted transaction. Nothing here sends funds.</p>
      <div className="mt-5 flex flex-wrap gap-3 text-[11px]"><span className="rounded-full border border-white/20 px-3 py-1.5">{plans.filter((plan) => plan.isActive).length} active plans</span><span className="rounded-full border border-white/20 px-3 py-1.5">{methods.filter((method) => method.isActive).length} active methods</span><span className="rounded-full border border-white/20 px-3 py-1.5">{pendingCount} awaiting review</span></div>
    </header>

    {feedback && <p role="status" className="rounded-lg border border-primary/15 bg-primary/[.04] px-4 py-3 text-xs leading-5">{feedback}</p>}
    {pricing.isLoading ? <div role="status" className="grid gap-3 sm:grid-cols-2">{Array.from({ length: 6 }, (_, index) => <div key={index} className="skeleton h-48 rounded-xl" />)}</div>
      : pricing.isError ? <div role="alert" className={`${box} p-5 text-sm text-destructive`}>Pricing configuration could not load. <button type="button" onClick={() => void pricing.refetch()} className="underline">Retry</button></div>
        : <section className={`${box} overflow-hidden`} data-testid="admin-pricing-plans">
          <div className="border-b border-border/70 p-5"><p className="font-mono text-[9px] uppercase tracking-[.14em] text-primary">01 / Catalog</p><h2 className="mt-1 text-lg font-bold">Six listing plans</h2><p className="mt-1 text-xs text-muted-foreground">New plans remain inactive and blank until explicitly configured. Activating a plan requires its Admin-set USD price.</p></div>
          <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">{plans.map((source) => {
            const plan = planDrafts[source.planNumber] ?? source;
            return <article key={source.planNumber} className="rounded-xl border border-border/80 bg-background/60 p-4">
              <div className="mb-3 flex items-center justify-between"><span className="font-mono text-[9px] uppercase tracking-wide text-primary">Plan {source.planNumber}</span><label className="flex items-center gap-2 text-[10px] font-semibold"><input type="checkbox" checked={plan.isActive} onChange={(event) => setPlanDrafts((state) => ({ ...state, [source.planNumber]: { ...plan, isActive: event.target.checked } }))} />Active</label></div>
              <label className={label}>Name<input value={plan.name} onChange={(event) => setPlanDrafts((state) => ({ ...state, [source.planNumber]: { ...plan, name: event.target.value } }))} className={input} maxLength={120} /></label>
              <label className={`${label} mt-3`}>USD price<input value={plan.priceUsd ?? ''} onChange={(event) => setPlanDrafts((state) => ({ ...state, [source.planNumber]: { ...plan, priceUsd: event.target.value || null } }))} className={input} inputMode="decimal" placeholder="Not set" /></label>
              <label className={`${label} mt-3`}>Description<textarea value={plan.description ?? ''} onChange={(event) => setPlanDrafts((state) => ({ ...state, [source.planNumber]: { ...plan, description: event.target.value || null } }))} className={`${input} min-h-20`} maxLength={2000} /></label>
              <div className="mt-3 grid grid-cols-[1fr_auto] items-end gap-2"><label className={label}>Display order<input type="number" min={0} value={plan.displayOrder} onChange={(event) => setPlanDrafts((state) => ({ ...state, [source.planNumber]: { ...plan, displayOrder: Number(event.target.value) } }))} className={input} /></label><button type="button" onClick={() => void savePlan(source.planNumber)} disabled={updatePlan.isPending} className="min-h-10 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground disabled:opacity-50">Save plan</button></div>
            </article>;
          })}</div>
        </section>}

    <section className={`${box} overflow-hidden`} data-testid="admin-payment-methods">
      <div className="border-b border-border/70 p-5"><p className="font-mono text-[9px] uppercase tracking-[.14em] text-primary">02 / Destinations</p><h2 className="mt-1 text-lg font-bold">Payment methods</h2><p className="mt-1 text-xs text-muted-foreground">Only verified Admin-configured addresses are shown to owners.</p></div>
      {pricing.isError ? <p className="p-5 text-xs text-muted-foreground">Methods are unavailable until the pricing configuration loads.</p> : methods.length === 0 ? <p className="p-5 text-xs text-muted-foreground">No payment methods have been configured.</p> : <div className="divide-y divide-border/70">{methods.map((method) => <article key={method.id} className="flex flex-wrap items-start justify-between gap-3 p-4">
        <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><strong className="text-sm">{method.label}</strong><span className={`rounded-full px-2 py-1 text-[9px] font-semibold ${method.isActive ? 'bg-emerald-50 text-emerald-900' : 'bg-secondary text-muted-foreground'}`}>{method.isActive ? 'Active' : 'Inactive'}</span></div><p className="mt-1 text-[11px] text-muted-foreground">{method.networkId} · {method.currencySymbol} · {method.assetType} · {method.tokenDecimals} decimals</p><p className="mt-1 break-all font-mono text-[10px]">{method.receivingAddress}</p>{method.tokenContractAddress && <p className="mt-1 break-all font-mono text-[10px] text-muted-foreground">Contract: {method.tokenContractAddress}</p>}</div>
        <button type="button" onClick={() => editMethod(method)} className="min-h-9 rounded-lg border border-border px-3 text-xs font-semibold hover:bg-secondary">Edit</button>
      </article>)}</div>}
      <form onSubmit={(event) => void saveMethod(event)} className="grid gap-3 border-t border-border/70 bg-background/50 p-4 sm:grid-cols-2 xl:grid-cols-3">
        <div className="sm:col-span-2 xl:col-span-3"><h3 className="text-sm font-bold">{editingMethodId ? 'Edit payment method' : 'Add payment method'}</h3></div>
        <label className={label}>Method label<input required maxLength={120} value={methodDraft.label} onChange={(event) => setMethodDraft({ ...methodDraft, label: event.target.value })} className={input} /></label>
        <label className={label}>Network<select required value={methodDraft.networkId} onChange={(event) => {
          const nextNetwork = networks.data?.items.find((network) => network.id === event.target.value);
          setMethodDraft({ ...methodDraft, networkId: event.target.value, ...(methodDraft.assetType === 'native' && nextNetwork?.family === 'evm' ? { tokenDecimals: 18 } : {}) });
        }} className={input}><option value="">Select network</option>{(networks.data?.items ?? []).map((network) => <option key={network.id} value={network.id}>{network.name}</option>)}</select>{networks.isError && <span role="alert">Network list unavailable. <button type="button" onClick={() => void networks.refetch()} className="underline">Retry</button></span>}</label>
        <label className={label}>Currency symbol<input required maxLength={24} value={methodDraft.currencySymbol} onChange={(event) => setMethodDraft({ ...methodDraft, currencySymbol: event.target.value })} className={input} /></label>
        <label className={label}>Asset type<select value={methodDraft.assetType} onChange={(event) => {
          const assetType = event.target.value as ProjectPaymentMethodInput['assetType'];
          const selectedNetwork = networks.data?.items.find((network) => network.id === methodDraft.networkId);
          setMethodDraft({ ...methodDraft, assetType, tokenContractAddress: assetType === 'native' ? null : methodDraft.tokenContractAddress, tokenDecimals: assetType === 'native' && selectedNetwork?.family === 'evm' ? 18 : methodDraft.tokenDecimals });
        }} className={input}><option value="native">Native asset</option><option value="token">Token</option></select></label>
        <label className={label}>Asset decimals<input type="number" min={0} max={36} required value={methodDraft.tokenDecimals} disabled={methodDraft.assetType === 'native' && networks.data?.items.find((network) => network.id === methodDraft.networkId)?.family === 'evm'} onChange={(event) => setMethodDraft({ ...methodDraft, tokenDecimals: Number(event.target.value) })} className={input} /></label>
        <label className={label}>Token contract address<input required={methodDraft.assetType === 'token'} disabled={methodDraft.assetType === 'native'} value={methodDraft.tokenContractAddress ?? ''} onChange={(event) => setMethodDraft({ ...methodDraft, tokenContractAddress: event.target.value || null })} className={input} /></label>
        <label className={`${label} sm:col-span-2 xl:col-span-3`}>Receiving address<input required maxLength={256} value={methodDraft.receivingAddress} onChange={(event) => setMethodDraft({ ...methodDraft, receivingAddress: event.target.value })} className={`${input} font-mono`} /></label>
        <label className={`${label} sm:col-span-2`}>Instructions<textarea maxLength={2000} value={methodDraft.instructions ?? ''} onChange={(event) => setMethodDraft({ ...methodDraft, instructions: event.target.value || null })} className={`${input} min-h-20`} /></label>
        <label className="flex min-h-10 items-center gap-2 text-xs font-semibold"><input type="checkbox" checked={methodDraft.isActive} onChange={(event) => setMethodDraft({ ...methodDraft, isActive: event.target.checked })} />Method active for owners</label>
        <div className="flex flex-wrap gap-2 sm:col-span-2 xl:col-span-3"><button type="submit" disabled={createMethod.isPending || updateMethod.isPending || networks.isError || networks.isLoading} className="min-h-10 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground disabled:opacity-50">{editingMethodId ? 'Save method' : 'Create method'}</button>{editingMethodId && <button type="button" onClick={() => { setEditingMethodId(null); setMethodDraft(emptyMethod); }} className="min-h-10 rounded-lg border border-border px-4 text-xs font-semibold">Cancel edit</button>}</div>
      </form>
    </section>

    <section className={`${box} overflow-hidden`} data-testid="admin-plan-payment-amounts">
      <div className="border-b border-border/70 p-5"><p className="font-mono text-[9px] uppercase tracking-[.14em] text-primary">03 / Exact mapping</p><h2 className="mt-1 text-lg font-bold">Token amount by plan and method</h2><p className="mt-1 text-xs text-muted-foreground">Each cell is independent; save the exact amount supplied by Admin. No rate is calculated or implied.</p></div>
      {methods.length === 0 ? <p className="p-5 text-xs text-muted-foreground">Create a payment method before mapping plan amounts.</p> : <div className="space-y-4 p-4">{plans.map((plan) => <article key={plan.planNumber} className="rounded-xl border border-border/80 p-4"><h3 className="font-mono text-[10px] uppercase tracking-wide text-primary">Plan {plan.planNumber} · {plan.name || 'Name not set'}</h3><div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{methods.map((method) => {
        const key = amountKey(plan.planNumber, method.id);
        return <div key={key} className="rounded-lg bg-background/70 p-3"><label className={label}>{method.label} / {method.currencySymbol}<span className="grid grid-cols-[1fr_auto] gap-2"><input inputMode="decimal" value={amountDrafts[key] ?? ''} onChange={(event) => setAmountDrafts((state) => ({ ...state, [key]: event.target.value }))} className={`${input} font-mono`} placeholder="Not set" /><button type="button" onClick={() => void saveAmount(plan.planNumber, method.id)} disabled={setAmount.isPending} className="rounded-lg bg-primary px-3 text-[10px] font-bold text-primary-foreground disabled:opacity-50">Save</button></span></label></div>;
      })}</div></article>)}</div>}
    </section>

    <section className={`${box} overflow-hidden`} data-testid="admin-payment-review">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border/70 p-5"><div><p className="font-mono text-[9px] uppercase tracking-[.14em] text-primary">04 / Audit queue</p><h2 className="mt-1 text-lg font-bold">Submitted payments</h2><p className="mt-1 text-xs text-muted-foreground">Chain verification and manual review are labeled separately in the record.</p></div><button type="button" onClick={() => void payments.refetch()} disabled={payments.isFetching} className="min-h-9 rounded-lg border border-border px-3 text-xs font-semibold">Refresh queue</button></div>
      {payments.isPending ? <div role="status" className="space-y-2 p-5"><div className="skeleton h-14 rounded-lg" /><div className="skeleton h-14 rounded-lg" /></div>
        : payments.isError ? <div role="alert" className="p-5 text-sm text-destructive">Payment queue could not load. <button type="button" onClick={() => void payments.refetch()} className="underline">Retry</button></div>
          : queue.length === 0 ? <div className="p-8 text-center"><p className="text-sm font-semibold">No submitted payments</p><p className="mt-1 text-xs text-muted-foreground">The queue is empty; no payment outcomes are assumed.</p></div>
            : <div className="grid lg:grid-cols-[minmax(0,.85fr)_minmax(0,1.15fr)]">
              <div className="divide-y divide-border/70 lg:border-r lg:border-border/70">{queue.map((payment) => <button type="button" key={payment.id} onClick={() => setSelectedPaymentId(payment.id)} aria-pressed={selectedPaymentId === payment.id} className={`w-full p-4 text-left ${selectedPaymentId === payment.id ? 'bg-primary/[.055]' : 'hover:bg-secondary/40'}`}>
                <span className="flex items-center justify-between gap-2"><strong className="truncate text-sm">{payment.projectName}</strong><span className={`rounded-full px-2 py-1 text-[9px] font-semibold ${statusTone(payment.status)}`}>{payment.status.replace('_', ' ')}</span></span>
                <span className="mt-1 block text-[10px] text-muted-foreground">{payment.ownerEmail ?? 'Owner unavailable'} · {payment.paymentMethodLabel}</span>
                <span className="mt-1 block font-mono text-[10px]">{payment.tokenAmount} {payment.currencySymbol} · {payment.receiptNumber}</span>
              </button>)}</div>
              {selectedPayment && <PaymentReview payment={selectedPayment} decision={decision} setDecision={setDecision} auditReason={auditReason} setAuditReason={setAuditReason} onReview={() => void reviewPayment()} busy={verify.isPending} />}
            </div>}
    </section>
  </main>;
}

function PaymentReview({ payment, decision, setDecision, auditReason, setAuditReason, onReview, busy }: {
  payment: AdminProjectPaymentRecord;
  decision: 'confirm' | 'reject';
  setDecision: (decision: 'confirm' | 'reject') => void;
  auditReason: string;
  setAuditReason: (reason: string) => void;
  onReview: () => void;
  busy: boolean;
}) {
  const isPending = payment.status === 'submitted' || payment.status === 'manual_review';
  return <div className="space-y-4 p-4 sm:p-5">
    <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="font-mono text-[9px] uppercase tracking-wide text-primary">{payment.receiptNumber}</p><h3 className="mt-1 text-lg font-bold">{payment.projectName}</h3><p className="text-xs text-muted-foreground">{payment.ownerEmail ?? 'Owner email unavailable'} · {new Date(payment.submittedAt).toLocaleString()}</p></div><span className={`rounded-full px-3 py-1.5 text-[10px] font-bold ${statusTone(payment.status)}`}>{payment.status.replace('_', ' ')}</span></div>
    {payment.verificationType === 'chain' ? <p className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs leading-5 text-emerald-950">Live RPC confirmation · chain verification returned for this payment.</p>
      : payment.verificationType === 'manual' || payment.status === 'manual_review' ? <p className="rounded-lg border border-orange-200 bg-orange-50 p-3 text-xs leading-5 text-orange-950">Manual review · this is not a live RPC confirmation. Review the transaction details and record a reason for the decision.</p>
        : <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-950">Submitted · verification type has not been returned yet.</p>}
    <dl className="grid gap-2 sm:grid-cols-2">
      <div className="rounded-lg bg-background/70 p-3"><dt className="text-[10px] text-muted-foreground">Plan</dt><dd className="mt-1 text-xs font-semibold">{payment.planName} · ${payment.usdAmount} USD</dd></div>
      <div className="rounded-lg bg-background/70 p-3"><dt className="text-[10px] text-muted-foreground">Submitted amount</dt><dd className="mt-1 break-all font-mono text-xs font-semibold">{payment.tokenAmount} {payment.currencySymbol}</dd></div>
      <div className="rounded-lg bg-background/70 p-3"><dt className="text-[10px] text-muted-foreground">Method / network</dt><dd className="mt-1 text-xs font-semibold">{payment.paymentMethodLabel} · {payment.networkId}</dd></div>
      <div className="rounded-lg bg-background/70 p-3"><dt className="text-[10px] text-muted-foreground">Destination</dt><dd className="mt-1 break-all font-mono text-[10px]">{payment.receivingAddress}</dd></div>
      <div className="rounded-lg bg-background/70 p-3 sm:col-span-2"><dt className="text-[10px] text-muted-foreground">Transaction hash</dt><dd className="mt-1 break-all font-mono text-[10px]">{payment.transactionHash}</dd></div>
      <div className="rounded-lg bg-background/70 p-3"><dt className="text-[10px] text-muted-foreground">Verification type</dt><dd className="mt-1 text-xs font-semibold">{payment.verificationType ?? 'Not provided'}</dd></div>
      <div className="rounded-lg bg-background/70 p-3"><dt className="text-[10px] text-muted-foreground">Verified at</dt><dd className="mt-1 text-xs font-semibold">{payment.verifiedAt ? new Date(payment.verifiedAt).toLocaleString() : 'Not verified'}</dd></div>
      {payment.verificationReason && <div className="rounded-lg bg-background/70 p-3 sm:col-span-2"><dt className="text-[10px] text-muted-foreground">Verification reason</dt><dd className="mt-1 whitespace-pre-wrap text-xs">{payment.verificationReason}</dd></div>}
    </dl>
    {payment.proofObjectPath && <PaymentProof paymentId={payment.id} />}
    {isPending && <section className="space-y-3 rounded-xl border border-border/80 p-4">
      <h4 className="text-sm font-bold">Record a review decision</h4>
      <div className="flex flex-wrap gap-4 text-xs"><label className="flex items-center gap-2"><input type="radio" name={`decision-${payment.id}`} checked={decision === 'confirm'} onChange={() => setDecision('confirm')} />Confirm</label><label className="flex items-center gap-2"><input type="radio" name={`decision-${payment.id}`} checked={decision === 'reject'} onChange={() => setDecision('reject')} />Reject</label></div>
      <label className={label}>Audit reason <span className="font-normal">Required for all manual decisions</span><textarea required value={auditReason} onChange={(event) => setAuditReason(event.target.value)} maxLength={2000} className={`${input} min-h-20`} placeholder="Record the basis for the decision." /></label>
      <button type="button" onClick={onReview} disabled={busy || !auditReason.trim()} className={`min-h-10 rounded-lg px-4 text-xs font-semibold disabled:opacity-50 ${decision === 'reject' ? 'border border-destructive/30 text-destructive' : 'bg-primary text-primary-foreground'}`}>{busy ? 'Saving decision…' : `Record ${decision}`}</button>
    </section>}
  </div>;
}
