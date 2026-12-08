import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Check, Copy, ExternalLink, FileImage, Plus, ShieldCheck, Trash2, X } from 'lucide-react';
import { getGetPublicOfficialSocialAccountsQueryKey, getListAdminOfficialSocialAccountsQueryKey, getListPublicFaqsQueryKey, getListAdminFaqsQueryKey, useListAdminOfficialSocialAccounts, useCreateAdminOfficialSocialAccount, useUpdateAdminOfficialSocialAccount, useDeleteAdminOfficialSocialAccount, useReorderAdminOfficialSocialAccounts, useRequestAdminOfficialSocialIconUpload, useListAdminFaqs, useCreateAdminFaq, useUpdateAdminFaq, useDeleteAdminFaq, useReorderAdminFaqs } from '@workspace/api-client-react';
import type { OfficialSocialAccount, OfficialSocialAccountInput, PublicFaq, PublicFaqInput } from '@workspace/api-client-react';
import { safeErrorDetails } from '@/lib/error-feedback';
import { AdminFieldError, AdminGuidance } from '@/components/admin-guidance';

type AdminTab = 'accounts' | 'faqs';
type SocialDraft = { platform: string; accountName: string; url: string; iconKey: string; iconPath: string; active: boolean; sortOrder: string; iconMode: 'catalog' | 'upload'; file: File | null };
type FaqDraft = { question: string; answer: string; category: string; active: boolean; sortOrder: string };
const ICON_CHOICES = ['globe', 'link', 'message-circle', 'send', 'at-sign', 'camera', 'video', 'play', 'users', 'newspaper', 'telegram', 'x', 'discord', 'instagram', 'facebook', 'youtube', 'medium', 'linkedin'];
const inputClass = 'blog-input';
const buttonClass = 'blog-btn';
const primaryClass = 'blog-btn-primary';
const blankSocial = (): SocialDraft => ({ platform: '', accountName: '', url: '', iconKey: 'globe', iconPath: '', active: true, sortOrder: '0', iconMode: 'catalog', file: null });
const blankFaq = (): FaqDraft => ({ question: '', answer: '', category: '', active: true, sortOrder: '0' });
const readable = (value: string) => value.replaceAll('_', ' ');

function socialDraftFrom(account: OfficialSocialAccount): SocialDraft {
  return { platform: account.platform, accountName: account.accountName, url: account.url, iconKey: account.iconKey ?? 'globe', iconPath: account.iconPath ?? '', active: account.active, sortOrder: String(account.sortOrder), iconMode: account.iconPath ? 'upload' : 'catalog', file: null };
}
function faqDraftFrom(faq: PublicFaq): FaqDraft {
  return { question: faq.question, answer: faq.answer, category: faq.category, active: faq.active, sortOrder: String(faq.sortOrder) };
}
function statusUrl(value: string) {
  try { const url = new URL(value); return url.protocol === 'https:'; } catch { return false; }
}

export default function AdminOfficialContent() {
  const client = useQueryClient();
  const [tab, setTab] = useState<AdminTab>('accounts');
  const [socialEdit, setSocialEdit] = useState<OfficialSocialAccount | null>(null);
  const [faqEdit, setFaqEdit] = useState<PublicFaq | null>(null);
  const [socialDraft, setSocialDraft] = useState<SocialDraft>(blankSocial);
  const [faqDraft, setFaqDraft] = useState<FaqDraft>(blankFaq);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const accountsQuery = useListAdminOfficialSocialAccounts({ query: { queryKey: getListAdminOfficialSocialAccountsQueryKey() } });
  const faqQuery = useListAdminFaqs({ query: { queryKey: getListAdminFaqsQueryKey() } });
  const createAccount = useCreateAdminOfficialSocialAccount();
  const updateAccount = useUpdateAdminOfficialSocialAccount();
  const deleteAccount = useDeleteAdminOfficialSocialAccount();
  const reorderAccounts = useReorderAdminOfficialSocialAccounts();
  const requestUpload = useRequestAdminOfficialSocialIconUpload();
  const createFaq = useCreateAdminFaq();
  const updateFaq = useUpdateAdminFaq();
  const deleteFaq = useDeleteAdminFaq();
  const reorderFaqs = useReorderAdminFaqs();
  const accounts = useMemo(() => [...(accountsQuery.data?.items ?? [])].sort((a, b) => a.sortOrder - b.sortOrder), [accountsQuery.data?.items]);
  const faqs = useMemo(() => [...(faqQuery.data?.items ?? [])].sort((a, b) => a.sortOrder - b.sortOrder), [faqQuery.data?.items]);
  const busy = createAccount.isPending || updateAccount.isPending || deleteAccount.isPending || reorderAccounts.isPending || requestUpload.isPending || createFaq.isPending || updateFaq.isPending || deleteFaq.isPending || reorderFaqs.isPending;

  const clearFeedback = () => { setStatus(''); setError(''); setCopied(false); };
  const refreshSocial = async () => Promise.all([
    client.invalidateQueries({ queryKey: getListAdminOfficialSocialAccountsQueryKey() }),
    client.invalidateQueries({ queryKey: getGetPublicOfficialSocialAccountsQueryKey() }),
  ]);
  const refreshFaqs = async () => Promise.all([
    client.invalidateQueries({ queryKey: getListAdminFaqsQueryKey() }),
    client.invalidateQueries({ queryKey: getListPublicFaqsQueryKey() }),
  ]);
  const fail = (message: string, cause: unknown) => { setStatus(`${message} Your edits remain available.`); setError(safeErrorDetails(cause)); };
  const copyDetails = async () => {
    try { await navigator.clipboard.writeText(error); setCopied(true); window.setTimeout(() => setCopied(false), 1600); }
    catch { setStatus('Clipboard access is unavailable. Select the error details and copy them manually.'); }
  };
  const cancelSocial = () => { setSocialEdit(null); setSocialDraft(blankSocial()); clearFeedback(); };
  const cancelFaq = () => { setFaqEdit(null); setFaqDraft(blankFaq()); clearFeedback(); };

  const submitSocial = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    clearFeedback();
    const { platform, accountName, url, iconKey, iconPath, active, sortOrder, file, iconMode } = socialDraft;
    const nextErrors = {
      ...(!platform.trim() ? { platform: 'Enter a platform or service name.' } : platform.trim().length > 60 ? { platform: 'Keep the platform name to 60 characters or fewer.' } : {}),
      ...(!accountName.trim() ? { accountName: 'Enter the public account display name.' } : accountName.trim().length > 120 ? { accountName: 'Keep the account name to 120 characters or fewer.' } : {}),
      ...(!statusUrl(url) ? { url: 'Enter a valid HTTPS account URL.' } : {}),
    };
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length) { setStatus('Review the highlighted account fields before saving.'); return; }
    let uploadedPath = iconMode === 'upload' ? iconPath.trim() : '';
    try {
      if (file) {
        const allowed = ['image/png', 'image/jpeg', 'image/webp'];
        if (!allowed.includes(file.type) || file.size < 1 || file.size > 5 * 1024 * 1024) {
          setStatus('Choose a PNG, JPEG or WebP image up to 5 MB. Your form values are unchanged.');
          return;
        }
        setStatus('Preparing the icon upload…');
        const upload = await requestUpload.mutateAsync({ data: { name: file.name, contentType: file.type as 'image/png' | 'image/jpeg' | 'image/webp', size: file.size } });
        const response = await fetch(upload.uploadURL, { method: 'PUT', headers: { 'Content-Type': file.type }, body: file });
        if (!response.ok) throw new Error(`Icon upload failed with status ${response.status}.`);
        uploadedPath = upload.objectPath;
      }
      const input: OfficialSocialAccountInput = {
        platform: platform.trim(), accountName: accountName.trim(), url: url.trim(),
        iconKey: iconMode === 'catalog' ? iconKey : null,
        iconPath: iconMode === 'upload' ? (uploadedPath || null) : null,
        active, sortOrder: Math.max(0, Number(sortOrder) || 0),
      };
      if (socialEdit) await updateAccount.mutateAsync({ accountId: socialEdit.id, data: { ...input, expectedVersion: socialEdit.version } });
      else await createAccount.mutateAsync({ data: input });
      await refreshSocial();
      setStatus(socialEdit ? 'Official account updated and public account lists refreshed.' : 'Official account created and public account list refreshed.');
      setError(''); setSocialEdit(null); setSocialDraft(blankSocial());
    } catch (cause) { fail('Official account could not be saved.', cause); }
  };

  const saveFaq = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    clearFeedback();
    const input: PublicFaqInput = {
      question: faqDraft.question.trim(), answer: faqDraft.answer.trim(), category: faqDraft.category.trim(),
      active: faqDraft.active, sortOrder: Math.max(0, Number(faqDraft.sortOrder) || 0),
    };
    const nextErrors = {
      ...(!input.question ? { faqQuestion: 'Enter a visitor question.' } : input.question.length > 300 ? { faqQuestion: 'Keep the question to 300 characters or fewer.' } : {}),
      ...(!input.answer ? { faqAnswer: 'Enter the answer visitors should see.' } : input.answer.length > 6000 ? { faqAnswer: 'Keep the answer to 6,000 characters or fewer.' } : {}),
      ...(!input.category ? { faqCategory: 'Enter a category.' } : input.category.length > 80 ? { faqCategory: 'Keep the category to 80 characters or fewer.' } : {}),
    };
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length) { setStatus('Review the highlighted FAQ fields before saving.'); return; }
    try {
      if (faqEdit) await updateFaq.mutateAsync({ faqId: faqEdit.id, data: { ...input, expectedVersion: faqEdit.version } });
      else await createFaq.mutateAsync({ data: input });
      await refreshFaqs();
      setStatus(faqEdit ? 'FAQ updated and public answers refreshed.' : 'FAQ created and public answers refreshed.');
      setError(''); setFaqEdit(null); setFaqDraft(blankFaq());
    } catch (cause) { fail('FAQ could not be saved.', cause); }
  };

  const toggleAccount = async (account: OfficialSocialAccount) => {
    clearFeedback();
    try {
      const data: OfficialSocialAccountInput = { platform: account.platform, accountName: account.accountName, url: account.url, iconKey: account.iconKey, iconPath: account.iconPath, active: !account.active, sortOrder: account.sortOrder };
      await updateAccount.mutateAsync({ accountId: account.id, data: { ...data, expectedVersion: account.version } });
      await refreshSocial(); setStatus(`Official account ${data.active ? 'published' : 'unpublished'}.`);
    } catch (cause) { fail('Account status could not be changed.', cause); }
  };
  const toggleFaq = async (faq: PublicFaq) => {
    clearFeedback();
    try {
      const data: PublicFaqInput = { question: faq.question, answer: faq.answer, category: faq.category, active: !faq.active, sortOrder: faq.sortOrder };
      await updateFaq.mutateAsync({ faqId: faq.id, data: { ...data, expectedVersion: faq.version } });
      await refreshFaqs(); setStatus(`FAQ ${data.active ? 'published' : 'unpublished'}.`);
    } catch (cause) { fail('FAQ status could not be changed.', cause); }
  };
  const moveAccount = async (index: number, direction: -1 | 1) => {
    const next = [...accounts]; const destination = index + direction;
    if (destination < 0 || destination >= next.length) return;
    [next[index], next[destination]] = [next[destination], next[index]]; clearFeedback();
    try {
      await reorderAccounts.mutateAsync({ data: { items: next.map((item, sortOrder) => ({ id: item.id, sortOrder })) } });
      await refreshSocial(); setStatus('Official account order saved.');
    } catch (cause) { fail('Account order could not be saved.', cause); }
  };
  const moveFaq = async (index: number, direction: -1 | 1) => {
    const next = [...faqs]; const destination = index + direction;
    if (destination < 0 || destination >= next.length) return;
    [next[index], next[destination]] = [next[destination], next[index]]; clearFeedback();
    try {
      await reorderFaqs.mutateAsync({ data: { items: next.map((item, sortOrder) => ({ id: item.id, sortOrder })) } });
      await refreshFaqs(); setStatus('FAQ order saved.');
    } catch (cause) { fail('FAQ order could not be saved.', cause); }
  };
  const removeAccount = async (account: OfficialSocialAccount) => {
    if (!window.confirm(`Remove the official account “${account.accountName}”?`)) return;
    clearFeedback();
    try { await deleteAccount.mutateAsync({ accountId: account.id }); await refreshSocial(); setStatus('Official account removed.'); }
    catch (cause) { fail('Official account could not be removed.', cause); }
  };
  const removeFaq = async (faq: PublicFaq) => {
    if (!window.confirm(`Delete this FAQ: “${faq.question}”?`)) return;
    clearFeedback();
    try { await deleteFaq.mutateAsync({ faqId: faq.id }); await refreshFaqs(); setStatus('FAQ deleted.'); }
    catch (cause) { fail('FAQ could not be deleted.', cause); }
  };

  return <section className="mt-6 space-y-5" data-testid="section-admin-official-content">
    <header className="overflow-hidden rounded-2xl bg-[#173f45] text-[#f3f4e8]">
      <div className="grid-field relative flex flex-wrap items-end justify-between gap-5 p-6 sm:p-8">
        <div><p className="font-mono text-[10px] uppercase tracking-[.18em] text-[#b2d3c9]">Airdrop Launchpad / trusted information</p><h2 className="font-display mt-2 text-3xl font-bold">Official content</h2><p className="mt-2 max-w-2xl text-sm leading-6 text-[#d1e1d9]">Manage verified social destinations and the answers visitors see. Changes publish to the public views when saved.</p></div>
        <span className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 font-mono text-[10px] text-[#d1e1d9]"><ShieldCheck className="h-4 w-4" />Version-checked updates</span>
      </div>
    </header>
     <AdminGuidance
       purpose="Maintain verified official destinations and public FAQ answers as separate content collections."
       scope="Active official accounts and FAQs are published on their public surfaces; order controls are shared with the corresponding public lists."
       confirm="Create or edit a record, choose whether it is active, and save. Publish status, ordering, and deletion actions report success only after their API updates complete."
     />
    <nav aria-label="Official content management" className="flex gap-2 border-b border-border/80 pb-3">
      {([['accounts', 'Official accounts'], ['faqs', 'FAQs']] as [AdminTab, string][]).map(([key, label]) => <button key={key} type="button" aria-pressed={tab === key} onClick={() => { setTab(key); clearFeedback(); }} className={`min-h-10 rounded-lg px-4 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${tab === key ? 'bg-primary text-primary-foreground' : 'border border-border bg-card text-muted-foreground hover:bg-secondary'}`} data-testid={`button-official-content-tab-${key}`}>{label}</button>)}
    </nav>
    {(status || error) && <div role={error ? 'alert' : 'status'} aria-live="polite" className={`rounded-xl border p-4 ${error ? 'border-destructive/25 bg-destructive/[.04]' : 'border-primary/20 bg-primary/[.04]'}`} data-testid="status-admin-official-content">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className={`text-sm font-semibold ${error ? 'text-destructive' : 'text-foreground'}`}>{status}</p>
        {error && <button type="button" onClick={() => void copyDetails()} className={buttonClass} data-testid="button-copy-official-content-error"><Copy className="h-3.5 w-3.5" />{copied ? 'Copied' : 'Copy details'}</button>}
      </div>
      {error && <pre className="mt-3 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-background/80 p-3 font-mono text-[11px] leading-5 text-muted-foreground" data-testid="text-official-content-error-details">{error}</pre>}
    </div>}

    {tab === 'accounts' && <div className="grid gap-5 xl:grid-cols-[minmax(0,1.05fr)_minmax(340px,.95fr)]">
      <section className="overflow-hidden rounded-2xl border border-card-border bg-card shadow-sm" aria-labelledby="social-list-title">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border/70 p-5"><div><p className="font-mono text-[9px] uppercase tracking-[.15em] text-primary">Account registry</p><h3 id="social-list-title" className="font-display mt-1 text-xl font-bold">Official accounts</h3></div><button type="button" onClick={() => { setSocialEdit(null); setSocialDraft({ ...blankSocial(), sortOrder: String(accounts.length) }); clearFeedback(); }} className={primaryClass} data-testid="button-add-official-account"><Plus className="h-4 w-4" />Add account</button></div>
        {accountsQuery.isLoading ? <div role="status" aria-label="Loading admin official accounts" className="space-y-2 p-5"><div className="skeleton h-16 rounded-xl" /><div className="skeleton h-16 rounded-xl" /></div>
          : accountsQuery.isError ? <div role="alert" className="p-5 text-sm text-destructive" data-testid="status-admin-accounts-load-error">Official accounts could not load. <button type="button" onClick={() => accountsQuery.refetch()} className="font-bold underline" data-testid="button-retry-admin-accounts">Retry</button></div>
            : accounts.length === 0 ? <div className="px-5 py-10 text-center" data-testid="empty-admin-accounts"><p className="text-sm font-semibold">No account records yet.</p><p className="mt-1 text-xs text-muted-foreground">Add only channels whose destination has been verified by your team.</p></div>
              : <ol className="divide-y divide-border/70">{accounts.map((account, index) => <li key={account.id} className="flex flex-wrap items-center gap-3 p-4" data-testid={`admin-official-account-${account.id}`}>
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-muted font-mono text-xs">{index + 1}</span>
                <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><p className="truncate text-sm font-bold">{account.accountName}</p><span className={`rounded-full px-2 py-1 font-mono text-[9px] uppercase ${account.active ? 'bg-emerald-50 text-emerald-900' : 'bg-muted text-muted-foreground'}`} data-testid={`status-account-${account.id}`}>{account.active ? 'Active' : 'Inactive'}</span></div><p className="mt-1 truncate text-xs text-muted-foreground">{account.platform} · order {account.sortOrder} · version {account.version}</p><a href={account.url} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex max-w-full items-center gap-1 truncate text-[10px] text-primary underline-offset-4 hover:underline" data-testid={`link-preview-account-${account.id}`}>{account.url}<ExternalLink className="h-3 w-3 shrink-0" /></a></div>
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" onClick={() => { setSocialEdit(account); setSocialDraft(socialDraftFrom(account)); clearFeedback(); }} className={buttonClass} data-testid={`button-edit-account-${account.id}`}>Edit</button>
                  <button type="button" onClick={() => void toggleAccount(account)} disabled={busy} className={buttonClass} data-testid={`button-toggle-account-${account.id}`}>{account.active ? 'Unpublish' : 'Publish'}</button>
                  <button type="button" aria-label={`Move ${account.accountName} up`} onClick={() => void moveAccount(index, -1)} disabled={busy || index === 0} className="blog-btn !min-h-9 !px-2" data-testid={`button-move-account-up-${account.id}`}><ArrowUp className="h-4 w-4" /></button>
                  <button type="button" aria-label={`Move ${account.accountName} down`} onClick={() => void moveAccount(index, 1)} disabled={busy || index === accounts.length - 1} className="blog-btn !min-h-9 !px-2" data-testid={`button-move-account-down-${account.id}`}><ArrowDown className="h-4 w-4" /></button>
                  <button type="button" aria-label={`Delete ${account.accountName}`} onClick={() => void removeAccount(account)} disabled={busy} className="blog-btn !min-h-9 !px-2 text-destructive" data-testid={`button-delete-account-${account.id}`}><Trash2 className="h-4 w-4" /></button>
                </div>
              </li>)}</ol>}
      </section>

      <section className="rounded-2xl border border-card-border bg-card p-5 shadow-sm sm:p-6" aria-labelledby="social-editor-title">
        <div className="mb-5 flex items-start justify-between gap-3"><div><p className="font-mono text-[9px] uppercase tracking-[.15em] text-primary">{socialEdit ? 'Edit record' : 'New record'}</p><h3 id="social-editor-title" className="font-display mt-1 text-xl font-bold">{socialEdit ? 'Update account' : 'Add official account'}</h3></div>{socialEdit && <span className="rounded-full bg-muted px-2.5 py-1 font-mono text-[9px]">v{socialEdit.version}</span>}</div>
        <form onSubmit={submitSocial} className="space-y-4" data-testid="form-official-account">
          <div className="grid gap-4 sm:grid-cols-2">
           <label className="space-y-1.5 text-xs font-semibold">Platform / service<input required maxLength={60} value={socialDraft.platform} onInvalid={() => setFieldErrors((current) => ({ ...current, platform: 'Enter a platform or service name.' }))} onChange={(e) => { setSocialDraft({ ...socialDraft, platform: e.target.value }); setFieldErrors((current) => ({ ...current, platform: '' })); }} aria-invalid={!!fieldErrors.platform} aria-describedby={fieldErrors.platform ? 'account-platform-error' : undefined} className={inputClass} placeholder="Use the service name" data-testid="input-account-platform" />{fieldErrors.platform && <AdminFieldError id="account-platform-error">{fieldErrors.platform}</AdminFieldError>}</label>
             <label className="space-y-1.5 text-xs font-semibold">Display name<input required maxLength={120} value={socialDraft.accountName} onInvalid={() => setFieldErrors((current) => ({ ...current, accountName: 'Enter the public account display name.' }))} onChange={(e) => { setSocialDraft({ ...socialDraft, accountName: e.target.value }); setFieldErrors((current) => ({ ...current, accountName: '' })); }} aria-invalid={!!fieldErrors.accountName} aria-describedby={fieldErrors.accountName ? 'account-name-error' : undefined} className={inputClass} placeholder="Public account name" data-testid="input-account-name" />{fieldErrors.accountName && <AdminFieldError id="account-name-error">{fieldErrors.accountName}</AdminFieldError>}</label>
          </div>
           <label className="block space-y-1.5 text-xs font-semibold">Official account URL<input required type="url" maxLength={2048} value={socialDraft.url} onInvalid={() => setFieldErrors((current) => ({ ...current, url: 'Enter a valid HTTPS account URL.' }))} onChange={(e) => { setSocialDraft({ ...socialDraft, url: e.target.value }); setFieldErrors((current) => ({ ...current, url: '' })); }} aria-invalid={!!fieldErrors.url} aria-describedby={fieldErrors.url ? 'account-url-error' : undefined} className={inputClass} placeholder="Paste a verified account URL" data-testid="input-account-url" />{fieldErrors.url && <AdminFieldError id="account-url-error">{fieldErrors.url}</AdminFieldError>}</label>
          <fieldset className="space-y-2"><legend className="text-xs font-semibold">Account icon</legend>
            <div className="flex flex-wrap gap-2"><label className="inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border border-border px-3 text-xs font-semibold"><input type="radio" name="iconMode" value="catalog" checked={socialDraft.iconMode === 'catalog'} onChange={() => setSocialDraft({ ...socialDraft, iconMode: 'catalog', file: null })} data-testid="radio-account-catalog-icon" />Catalog icon</label><label className="inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border border-border px-3 text-xs font-semibold"><input type="radio" name="iconMode" value="upload" checked={socialDraft.iconMode === 'upload'} onChange={() => setSocialDraft({ ...socialDraft, iconMode: 'upload' })} data-testid="radio-account-upload-icon" />Upload image</label></div>
            {socialDraft.iconMode === 'catalog' ? <label className="block space-y-1.5 text-xs font-semibold">Choose an icon<select value={socialDraft.iconKey} onChange={(e) => setSocialDraft({ ...socialDraft, iconKey: e.target.value })} className={inputClass} data-testid="select-account-icon">{ICON_CHOICES.map((key) => <option key={key} value={key}>{readable(key)}</option>)}</select></label>
              : <label className="flex min-h-20 cursor-pointer flex-col justify-center rounded-xl border border-dashed border-border bg-background/60 px-4 py-3 text-xs"><span className="inline-flex items-center gap-2 font-semibold"><FileImage className="h-4 w-4 text-primary" />{socialDraft.file?.name ?? 'Choose PNG, JPEG or WebP · up to 5 MB'}</span><span className="mt-1 text-muted-foreground">Image bytes are uploaded directly to the provided storage URL.</span><input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setSocialDraft({ ...socialDraft, file: e.target.files?.[0] ?? null })} className="sr-only" data-testid="input-account-icon-file" /></label>}
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end"><label className="space-y-1.5 text-xs font-semibold">Display order<input type="number" min="0" step="1" value={socialDraft.sortOrder} onChange={(e) => setSocialDraft({ ...socialDraft, sortOrder: e.target.value })} className={inputClass} data-testid="input-account-sort-order" /></label><label className="inline-flex min-h-10 items-center gap-2 text-xs font-semibold"><input type="checkbox" checked={socialDraft.active} onChange={(e) => setSocialDraft({ ...socialDraft, active: e.target.checked })} data-testid="checkbox-account-active" />Publish immediately</label></div>
          <div className="rounded-xl border border-border/80 bg-background/65 p-4" data-testid="preview-official-account"><p className="font-mono text-[9px] uppercase tracking-[.15em] text-muted-foreground">Visitor preview</p><div className="mt-3 flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-primary/10 text-primary"><ShieldCheck className="h-5 w-5" /></span><span className="min-w-0"><strong className="block truncate text-sm">{socialDraft.accountName || 'Account display name'}</strong><span className="block truncate text-xs text-muted-foreground">{socialDraft.platform || 'Platform'} · {socialDraft.active ? 'Published' : 'Hidden'}</span></span></div><p className="mt-2 break-all text-[10px] text-muted-foreground">{socialDraft.url || 'The supplied official URL appears here.'}</p></div>
          <div className="flex flex-wrap gap-2"><button type="submit" disabled={busy} className={primaryClass} data-testid="button-save-official-account">{busy ? 'Saving…' : socialEdit ? 'Save account' : 'Create account'}</button>{(socialEdit || socialDraft.platform || socialDraft.accountName || socialDraft.url) && <button type="button" onClick={cancelSocial} className={buttonClass} data-testid="button-cancel-account-edit"><X className="h-3.5 w-3.5" />Cancel</button>}</div>
          <p className="text-[10px] leading-5 text-muted-foreground">The account becomes available to visitors only when active. Existing edits use expected version {socialEdit ? socialEdit.version : '—'} to prevent overwriting a newer update.</p>
        </form>
      </section>
    </div>}

    {tab === 'faqs' && <div className="grid gap-5 xl:grid-cols-[minmax(0,1.05fr)_minmax(340px,.95fr)]">
      <section className="overflow-hidden rounded-2xl border border-card-border bg-card shadow-sm" aria-labelledby="faq-admin-list-title">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border/70 p-5"><div><p className="font-mono text-[9px] uppercase tracking-[.15em] text-primary">Public answers</p><h3 id="faq-admin-list-title" className="font-display mt-1 text-xl font-bold">FAQ records</h3></div><button type="button" onClick={() => { setFaqEdit(null); setFaqDraft({ ...blankFaq(), sortOrder: String(faqs.length) }); clearFeedback(); }} className={primaryClass} data-testid="button-add-faq"><Plus className="h-4 w-4" />Add FAQ</button></div>
        {faqQuery.isLoading ? <div role="status" aria-label="Loading admin FAQs" className="space-y-2 p-5"><div className="skeleton h-16 rounded-xl" /><div className="skeleton h-16 rounded-xl" /></div>
          : faqQuery.isError ? <div role="alert" className="p-5 text-sm text-destructive" data-testid="status-admin-faqs-load-error">FAQs could not load. <button type="button" onClick={() => faqQuery.refetch()} className="font-bold underline" data-testid="button-retry-admin-faqs">Retry</button></div>
            : faqs.length === 0 ? <div className="px-5 py-10 text-center" data-testid="empty-admin-faqs"><p className="text-sm font-semibold">No FAQ records yet.</p><p className="mt-1 text-xs text-muted-foreground">Add a clear answer for visitors and choose a category.</p></div>
              : <ol className="divide-y divide-border/70">{faqs.map((faq, index) => <li key={faq.id} className="flex flex-wrap items-center gap-3 p-4" data-testid={`admin-faq-${faq.id}`}>
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-muted font-mono text-xs">{index + 1}</span>
                <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><p className="line-clamp-2 text-sm font-bold">{faq.question}</p><span className={`rounded-full px-2 py-1 font-mono text-[9px] uppercase ${faq.active ? 'bg-emerald-50 text-emerald-900' : 'bg-muted text-muted-foreground'}`} data-testid={`status-faq-${faq.id}`}>{faq.active ? 'Active' : 'Inactive'}</span></div><p className="mt-1 text-xs text-muted-foreground">{faq.category} · order {faq.sortOrder} · version {faq.version}</p><p className="mt-1 line-clamp-2 text-[11px] leading-5 text-muted-foreground">{faq.answer}</p></div>
                <div className="flex flex-wrap gap-1.5"><button type="button" onClick={() => { setFaqEdit(faq); setFaqDraft(faqDraftFrom(faq)); clearFeedback(); }} className={buttonClass} data-testid={`button-edit-faq-${faq.id}`}>Edit</button><button type="button" onClick={() => void toggleFaq(faq)} disabled={busy} className={buttonClass} data-testid={`button-toggle-faq-${faq.id}`}>{faq.active ? 'Unpublish' : 'Publish'}</button><button type="button" aria-label={`Move FAQ up: ${faq.question}`} onClick={() => void moveFaq(index, -1)} disabled={busy || index === 0} className="blog-btn !min-h-9 !px-2" data-testid={`button-move-faq-up-${faq.id}`}><ArrowUp className="h-4 w-4" /></button><button type="button" aria-label={`Move FAQ down: ${faq.question}`} onClick={() => void moveFaq(index, 1)} disabled={busy || index === faqs.length - 1} className="blog-btn !min-h-9 !px-2" data-testid={`button-move-faq-down-${faq.id}`}><ArrowDown className="h-4 w-4" /></button><button type="button" aria-label={`Delete FAQ: ${faq.question}`} onClick={() => void removeFaq(faq)} disabled={busy} className="blog-btn !min-h-9 !px-2 text-destructive" data-testid={`button-delete-faq-${faq.id}`}><Trash2 className="h-4 w-4" /></button></div>
              </li>)}</ol>}
      </section>
      <section className="rounded-2xl border border-card-border bg-card p-5 shadow-sm sm:p-6" aria-labelledby="faq-editor-title">
        <div className="mb-5 flex items-start justify-between gap-3"><div><p className="font-mono text-[9px] uppercase tracking-[.15em] text-primary">{faqEdit ? 'Edit record' : 'New record'}</p><h3 id="faq-editor-title" className="font-display mt-1 text-xl font-bold">{faqEdit ? 'Update FAQ' : 'Add an answer'}</h3></div>{faqEdit && <span className="rounded-full bg-muted px-2.5 py-1 font-mono text-[9px]">v{faqEdit.version}</span>}</div>
        <form onSubmit={saveFaq} className="space-y-4" data-testid="form-admin-faq">
           <label className="block space-y-1.5 text-xs font-semibold">Question<input required maxLength={300} value={faqDraft.question} onInvalid={() => setFieldErrors((current) => ({ ...current, faqQuestion: 'Enter a visitor question.' }))} onChange={(e) => { setFaqDraft({ ...faqDraft, question: e.target.value }); setFieldErrors((current) => ({ ...current, faqQuestion: '' })); }} aria-invalid={!!fieldErrors.faqQuestion} aria-describedby={fieldErrors.faqQuestion ? 'faq-question-error' : undefined} className={inputClass} placeholder="Write the visitor's question" data-testid="input-faq-question" />{fieldErrors.faqQuestion && <AdminFieldError id="faq-question-error">{fieldErrors.faqQuestion}</AdminFieldError>}</label>
           <label className="block space-y-1.5 text-xs font-semibold">Answer<textarea required maxLength={6000} rows={7} value={faqDraft.answer} onInvalid={() => setFieldErrors((current) => ({ ...current, faqAnswer: 'Enter the answer visitors should see.' }))} onChange={(e) => { setFaqDraft({ ...faqDraft, answer: e.target.value }); setFieldErrors((current) => ({ ...current, faqAnswer: '' })); }} aria-invalid={!!fieldErrors.faqAnswer} aria-describedby={fieldErrors.faqAnswer ? 'faq-answer-error' : undefined} className={inputClass} placeholder="Enter the published answer" data-testid="input-faq-answer" />{fieldErrors.faqAnswer && <AdminFieldError id="faq-answer-error">{fieldErrors.faqAnswer}</AdminFieldError>}</label>
           <div className="grid gap-4 sm:grid-cols-[1fr_auto]"><label className="space-y-1.5 text-xs font-semibold">Category<input required maxLength={80} value={faqDraft.category} onInvalid={() => setFieldErrors((current) => ({ ...current, faqCategory: 'Enter a category.' }))} onChange={(e) => { setFaqDraft({ ...faqDraft, category: e.target.value }); setFieldErrors((current) => ({ ...current, faqCategory: '' })); }} aria-invalid={!!fieldErrors.faqCategory} aria-describedby={fieldErrors.faqCategory ? 'faq-category-error' : undefined} list="faq-category-options" className={inputClass} placeholder="Create or choose a category" data-testid="input-faq-category" />{fieldErrors.faqCategory && <AdminFieldError id="faq-category-error">{fieldErrors.faqCategory}</AdminFieldError>}<datalist id="faq-category-options">{[...new Set(faqs.map((item) => item.category))].map((category) => <option key={category} value={category} />)}</datalist></label><label className="space-y-1.5 text-xs font-semibold">Display order<input type="number" min="0" step="1" value={faqDraft.sortOrder} onChange={(e) => setFaqDraft({ ...faqDraft, sortOrder: e.target.value })} className={inputClass} data-testid="input-faq-sort-order" /></label></div>
          <label className="inline-flex min-h-10 items-center gap-2 text-xs font-semibold"><input type="checkbox" checked={faqDraft.active} onChange={(e) => setFaqDraft({ ...faqDraft, active: e.target.checked })} data-testid="checkbox-faq-active" />Publish answer</label>
          <div className="rounded-xl border border-border/80 bg-background/65 p-4" data-testid="preview-faq"><p className="font-mono text-[9px] uppercase tracking-[.15em] text-muted-foreground">Visitor preview · {faqDraft.category || 'Category'}</p><p className="mt-3 text-sm font-bold">{faqDraft.question || 'Your question will appear here'}</p><p className="mt-2 whitespace-pre-line text-xs leading-6 text-muted-foreground">{faqDraft.answer || 'Your answer will appear here.'}</p><span className={`mt-3 inline-flex rounded-full px-2 py-1 font-mono text-[9px] uppercase ${faqDraft.active ? 'bg-emerald-50 text-emerald-900' : 'bg-muted text-muted-foreground'}`}>{faqDraft.active ? 'Published when saved' : 'Hidden when saved'}</span></div>
          <div className="flex flex-wrap gap-2"><button type="submit" disabled={busy} className={primaryClass} data-testid="button-save-faq">{busy ? 'Saving…' : faqEdit ? 'Save FAQ' : 'Create FAQ'}</button>{(faqEdit || faqDraft.question || faqDraft.answer || faqDraft.category) && <button type="button" onClick={cancelFaq} className={buttonClass} data-testid="button-cancel-faq-edit"><X className="h-3.5 w-3.5" />Cancel</button>}</div>
          <p className="text-[10px] leading-5 text-muted-foreground">Categories are created by entering a category name. Reordering and active status are saved to the same FAQ record set. Existing edits use expected version {faqEdit ? faqEdit.version : '—'}.</p>
        </form>
      </section>
    </div>}
    {status && !error && <p className="sr-only" role="status"><Check className="inline h-3 w-3" />{status}</p>}
  </section>;
}
