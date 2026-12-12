import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '@/lib/app-auth';
import {
  AlertTriangle, ArrowUpRight, CheckCircle2, CircleHelp, ClipboardCheck, Copy, FileCheck,
  FileImage, Fingerprint, Globe2, KeyRound, Layers3, LifeBuoy, Link as LinkIcon, Link2Off,
  Lock, LockKeyhole, MessagesSquare, SearchCheck, ShieldCheck, Wallet,
  type LucideIcon,
} from 'lucide-react';
import { Link } from 'wouter';
import type { ComponentType } from 'react';
import { getGetAdminSafetyGuideDraftQueryKey, getGetPublicSafetyGuideQueryKey, useGetAdminSafetyGuideDraft, useGetPublicSafetyGuide, useRequestSafetyReportEvidenceUpload, useSubmitSafetyReport } from '@workspace/api-client-react';
import type { SafetyReportCategory, SafetyReportReceipt } from '@workspace/api-client-react';
import PublicOfficialAccounts from '@/components/official-social-accounts';
import { safeErrorDetails } from '@/lib/error-feedback';

const OfficialAccountsWithWarning = PublicOfficialAccounts as ComponentType<{ safetyWarning: boolean }>;
const panel = 'rounded-2xl border border-card-border bg-card shadow-sm';
const control = 'blog-input';
const categories: { value: SafetyReportCategory; label: string }[] = [
  { value: 'fake_launchpad_account', label: 'Fake Airdrop Launchpad account' },
  { value: 'suspicious_project_listing', label: 'Suspicious project listing' },
  { value: 'fake_claim_link', label: 'Fake claim link' },
  { value: 'fraudulent_social_account', label: 'Fraudulent social account' },
  { value: 'phishing_website', label: 'Phishing website' },
  { value: 'suspicious_platform_content', label: 'Suspicious platform content' },
  { value: 'other', label: 'Other' },
];
const sectionIconMap: Record<string, LucideIcon> = {
  'shield-check': ShieldCheck, 'search-check': SearchCheck, 'key-round': KeyRound,
  fingerprint: Fingerprint, 'link-2-off': Link2Off, 'layers-3': Layers3,
  'user-round-shield': ShieldCheck, 'messages-square': MessagesSquare,
  'clipboard-check': ClipboardCheck, 'life-buoy': LifeBuoy, globe: Globe2,
  link: LinkIcon, wallet: Wallet, lock: Lock, 'alert-triangle': AlertTriangle,
  'file-check': FileCheck, 'circle-help': CircleHelp,
};
const slug = (value: string, id: string) => `${value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'guide-section'}-${id.slice(0, 8)}`;

export default function StaySafePage() {
  const isPreview = typeof window !== 'undefined' && window.location.pathname.replace(/\/+$/, '') === '/stay-safe/preview';
  const publicQuery = useGetPublicSafetyGuide({ query: { queryKey: getGetPublicSafetyGuideQueryKey(), enabled: !isPreview, refetchInterval: 60_000, refetchOnWindowFocus: true } });
  const draftQuery = useGetAdminSafetyGuideDraft({ query: { queryKey: getGetAdminSafetyGuideDraftQueryKey(), enabled: isPreview } });
  const query = isPreview ? draftQuery : publicQuery;
  const guide = query.data;
  const { isLoaded, isSignedIn } = useAuth();
  const evidenceUpload = useRequestSafetyReportEvidenceUpload();
  const submitReport = useSubmitSafetyReport();
  const submissionKey = useRef<string>(crypto.randomUUID());
  const [category, setCategory] = useState<SafetyReportCategory>('other');
  const [name, setName] = useState('');
  const [suspiciousUrl, setSuspiciousUrl] = useState('');
  const [description, setDescription] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [receipt, setReceipt] = useState<SafetyReportReceipt | null>(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const busy = isSubmitting || evidenceUpload.isPending || submitReport.isPending;
  const sections = useMemo(() => [...(guide?.sections ?? [])].filter((item) => item.active).sort((a, b) => a.sortOrder - b.sortOrder), [guide?.sections]);
  const warnings = useMemo(() => [...(guide?.warnings ?? [])].filter((item) => item.active).sort((a, b) => a.sortOrder - b.sortOrder), [guide?.warnings]);
  const faqs = useMemo(() => [...(guide?.faqs ?? [])].filter((item) => item.active).sort((a, b) => a.sortOrder - b.sortOrder), [guide?.faqs]);

  useEffect(() => {
    document.title = `${guide?.title ?? 'Stay Safe'} – Airdrop Launchpad Security Guide`;
    const descriptionTag = document.querySelector('meta[name="description"]') ?? document.createElement('meta');
    descriptionTag.setAttribute('name', 'description');
    descriptionTag.setAttribute('content', guide?.metaDescription ?? '');
    if (!descriptionTag.parentElement) document.head.appendChild(descriptionTag);
    let robots = document.querySelector('meta[name="robots"]') as HTMLMetaElement | null;
    if (isPreview || (guide && !guide.isPublished)) {
      if (!robots) { robots = document.createElement('meta'); robots.name = 'robots'; document.head.appendChild(robots); }
      robots.content = 'noindex, nofollow';
    } else if (robots?.content === 'noindex, nofollow') robots.remove();
    return () => { if (robots?.content === 'noindex, nofollow') robots.remove(); };
  }, [guide?.metaDescription, guide?.isPublished, isPreview]);

  const copyError = async () => {
    try { await navigator.clipboard.writeText(error); setCopied(true); window.setTimeout(() => setCopied(false), 1500); }
    catch { setError(`${error}\nClipboard access is unavailable. Select the details and copy them manually.`); }
  };
  const startFresh = () => {
    submissionKey.current = crypto.randomUUID();
    setReceipt(null); setName(''); setSuspiciousUrl(''); setDescription(''); setFile(null); setCategory('other'); setError('');
  };
  const report = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isSignedIn || busy) return;
    setError('');
    const cleanName = name.trim(), cleanDescription = description.trim(), cleanUrl = suspiciousUrl.trim();
    if (!cleanName || cleanName.length > 160 || !cleanDescription || cleanDescription.length > 8000 || cleanUrl.length > 2048) {
      setError('Check the form lengths: name up to 160 characters, description up to 8,000, and URL up to 2,048.');
      return;
    }
    let uploadId: string | null = null;
    setIsSubmitting(true);
    try {
      if (file) {
        if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size < 1 || file.size > 5 * 1024 * 1024) {
          setError('Evidence must be a PNG, JPEG or WebP image no larger than 5 MiB.');
          return;
        }
        const upload = await evidenceUpload.mutateAsync({ data: { name: file.name, contentType: file.type as 'image/png' | 'image/jpeg' | 'image/webp', size: file.size } });
        const response = await fetch(upload.uploadURL, { method: 'PUT', headers: { 'Content-Type': file.type }, body: file });
        if (!response.ok) throw new Error(`Evidence upload failed with status ${response.status}.`);
        uploadId = upload.uploadId;
      }
      const result = await submitReport.mutateAsync({ data: { submissionKey: submissionKey.current, category, name: cleanName, suspiciousUrl: cleanUrl || null, description: cleanDescription, uploadId } });
      setReceipt(result);
    } catch (cause) { setError(safeErrorDetails(cause)); }
    finally { setIsSubmitting(false); }
  };

  return <main className="min-h-[100dvh] bg-background">
    {isPreview && <div className="border-b border-amber-300/60 bg-amber-50 px-4 py-2 text-center text-xs font-bold text-amber-950" role="status">Private draft preview · changes are not public until published</div>}
    <header className="relative overflow-hidden bg-[#17302f] text-[#f3f4e8]">
      <div className="hero-mesh hero-grid absolute inset-0 opacity-70" aria-hidden="true" />
      <div className="relative mx-auto max-w-7xl px-5 py-12 sm:px-8 sm:py-16">
        <p className="font-mono text-[10px] uppercase tracking-[.18em] text-[#bfdcc9]">Airdrop Launchpad / security guide</p>
        <div className="mt-4 grid gap-7 lg:grid-cols-[1fr_auto] lg:items-end">
          <div><h1 className="font-display max-w-4xl text-4xl font-bold leading-[1.05] sm:text-6xl">{guide?.title ?? 'Stay safe while exploring'}</h1><p className="mt-5 max-w-2xl text-sm leading-7 text-[#d1e1d9]">Practical checks for campaign information, external links, wallets and claims. Stay cautious: no listing or guide can guarantee that an external project is safe.</p></div>
          <div className="flex w-fit items-center gap-3 rounded-xl border border-white/15 bg-white/[.06] px-4 py-3"><ShieldCheck className="h-5 w-5 text-[#bfdcc9]" /><span className="text-xs font-semibold">Information, not a guarantee</span></div>
        </div>
      </div>
    </header>
    <div className="mx-auto grid min-w-0 max-w-7xl grid-cols-[minmax(0,1fr)] gap-8 px-5 py-8 sm:px-8 lg:grid-cols-[230px_minmax(0,1fr)] lg:gap-12">
      <nav aria-label="Stay Safe sections" className="h-fit min-w-0 rounded-2xl border border-border bg-card p-4 lg:sticky lg:top-6">
        <p className="font-mono text-[9px] uppercase tracking-[.16em] text-primary">On this page</p>
        <div className="mt-3 flex gap-2 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible">
          {sections.map((section) => <a key={section.id} href={`#${slug(section.heading, section.id)}`} className="shrink-0 rounded-lg px-3 py-2 text-xs font-semibold text-muted-foreground hover:bg-primary/[.06] hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{section.heading}</a>)}
          {warnings.length > 0 && <a href="#safety-warnings" className="shrink-0 rounded-lg px-3 py-2 text-xs font-semibold text-muted-foreground hover:bg-primary/[.06] hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Warnings</a>}
          <a href="#safety-faq" className="shrink-0 rounded-lg px-3 py-2 text-xs font-semibold text-muted-foreground hover:bg-primary/[.06] hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">FAQs</a>
          <a href="#report-suspicious" className="shrink-0 rounded-lg px-3 py-2 text-xs font-semibold text-muted-foreground hover:bg-primary/[.06] hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Report activity</a>
        </div>
      </nav>
      <div className="min-w-0 space-y-10">
        {query.isLoading ? <div role="status" aria-label="Loading safety guide" className="space-y-4"><div className="skeleton h-32 rounded-2xl" /><div className="skeleton h-32 rounded-2xl" /><div className="skeleton h-32 rounded-2xl" /></div>
          : query.isError ? <div role="alert" className={`${panel} p-6 text-sm text-destructive`} data-testid="status-safety-guide-error">The safety guide could not be loaded. No draft or example content is shown. <button type="button" onClick={() => query.refetch()} className="ml-1 font-bold underline">Try again</button></div>
            : !guide ? <div className={`${panel} p-8 text-center`} data-testid="empty-safety-guide"><h2 className="font-display text-xl font-bold">Guide unavailable</h2><p className="mt-2 text-sm text-muted-foreground">There is no content to display right now.</p></div>
              : <>
                {!guide.isPublished && <div className="rounded-xl border border-amber-300/60 bg-amber-50 p-4 text-sm text-amber-950" role="status">This guide is not published. Only authorized preview visitors can see this draft.</div>}
                 {sections.length ? <div className="space-y-5">{sections.map((section, index) => {
                   const SectionIcon = section.iconKey ? sectionIconMap[section.iconKey] : null;
                   return <article id={slug(section.heading, section.id)} key={section.id} className={`${panel} scroll-mt-6 p-5 sm:p-7`} data-testid={`safety-section-${section.id}`}>
                   <div className="flex gap-4"><span className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-xl bg-primary/[.08] font-mono text-xs text-primary">{section.iconUrl ? <img src={section.iconUrl} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" /> : SectionIcon ? <SectionIcon aria-hidden="true" className="h-5 w-5" /> : String(index + 1).padStart(2, '0')}</span><div className="min-w-0 flex-1"><h2 className="font-display text-xl font-bold sm:text-2xl">{section.heading}</h2>{section.imageUrl && <img src={section.imageUrl} alt={section.imageAlt ?? ''} loading="lazy" decoding="async" className="mt-5 max-h-80 w-full rounded-xl border border-border object-cover" />}{section.body && <p className="mt-4 whitespace-pre-line text-sm leading-7 text-muted-foreground">{section.body}</p>}</div></div>
                   </article>;
                 })}</div> : <div className={`${panel} p-7 text-sm text-muted-foreground`} data-testid="empty-safety-sections">No guide sections are currently available.</div>}
                {warnings.length > 0 && <section id="safety-warnings" aria-labelledby="safety-warnings-title" className="scroll-mt-6" data-testid="section-safety-warnings">
                  <div className="mb-4 flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-amber-100 text-amber-900"><AlertTriangle className="h-5 w-5" /></span><div><p className="font-mono text-[9px] uppercase tracking-[.16em] text-amber-800">Before you connect</p><h2 id="safety-warnings-title" className="font-display text-2xl font-bold">Important warnings</h2></div></div>
                   <div className="space-y-3">{warnings.map((warning) => {
                     const palette = warning.severity === 'critical'
                       ? 'border-rose-300/70 bg-rose-50/80 text-rose-950'
                       : warning.severity === 'info'
                         ? 'border-sky-300/70 bg-sky-50/80 text-sky-950'
                         : 'border-amber-300/70 bg-amber-50/80 text-amber-950';
                     return <article key={warning.id} className={`rounded-xl border p-5 ${palette}`} data-testid={`safety-warning-${warning.id}`}><p className="font-mono text-[9px] font-bold uppercase tracking-[.14em] opacity-70">{warning.severity}</p><p className="mt-1 font-semibold">{warning.title}</p><p className="mt-2 whitespace-pre-line text-sm leading-6 opacity-85">{warning.body}</p></article>;
                   })}</div>
                </section>}
                <section id="safety-faq" aria-labelledby="safety-faq-title" className="scroll-mt-6" data-testid="section-safety-faq">
                  <p className="font-mono text-[9px] uppercase tracking-[.16em] text-primary">Shared FAQ system</p><h2 id="safety-faq-title" className="font-display mt-2 text-2xl font-bold">Frequently asked questions</h2>
                  {faqs.length ? <div className={`${panel} mt-4 divide-y divide-border/70 px-5`} data-testid="list-safety-faq">{faqs.map((faq) => <details key={faq.id} className="group py-4"><summary className="cursor-pointer text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{faq.question}</summary><p className="mt-3 whitespace-pre-line text-sm leading-6 text-muted-foreground">{faq.answer}</p></details>)}</div> : <p className="mt-4 rounded-xl border border-dashed border-border p-5 text-sm text-muted-foreground" data-testid="empty-safety-faq">No safety FAQs are available right now.</p>}
                </section>
                <OfficialAccountsWithWarning safetyWarning />
                {!isPreview && <section id="report-suspicious" aria-labelledby="report-title" className={`${panel} scroll-mt-6 p-5 sm:p-7`} data-testid="section-safety-report">
                  <div className="flex items-start gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/[.08] text-primary"><LockKeyhole className="h-5 w-5" /></span><div><p className="font-mono text-[9px] uppercase tracking-[.16em] text-primary">Private review queue</p><h2 id="report-title" className="font-display mt-1 text-2xl font-bold">Report a Suspicious Project or Activity</h2><p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">Send a report to our team for review. We cannot guarantee a particular outcome or verify every third-party destination.</p></div></div>
                  {!isLoaded ? <div role="status" className="mt-6 skeleton h-28 rounded-xl" aria-label="Checking sign-in status" />
                    : !isSignedIn ? <div className="mt-6 rounded-xl border border-border bg-muted/40 p-5" data-testid="safety-report-signed-out"><p className="text-sm font-semibold">Sign in to submit a private report.</p><p className="mt-1 text-xs leading-5 text-muted-foreground">Report details are available only to you and authorized reviewers.</p><Link href="/login" className="blog-btn-primary mt-4">Sign in to continue <ArrowUpRight className="h-4 w-4" /></Link></div>
                      : receipt ? <div className="mt-6 rounded-xl border border-emerald-300/60 bg-emerald-50 p-5" role="status" data-testid="status-report-success"><CheckCircle2 className="h-5 w-5 text-emerald-800" /><h3 className="mt-2 text-sm font-bold text-emerald-950">Report received</h3><p className="mt-1 text-sm text-emerald-900">Reference <strong className="font-mono">{receipt.reference}</strong>{receipt.duplicate ? ' · This matches a recent report; no duplicate report was created.' : ''}</p><button type="button" onClick={startFresh} className="blog-btn mt-4">Submit another report</button></div>
                        : <form onSubmit={report} className="mt-6 space-y-4" data-testid="form-safety-report">
                          {error && <div role="alert" className="rounded-xl border border-destructive/25 bg-destructive/[.04] p-4 text-sm text-destructive" data-testid="status-report-error"><p className="font-semibold">The report could not be completed.</p><pre className="mt-2 whitespace-pre-wrap break-words font-mono text-[11px] leading-5">{error}</pre><button type="button" onClick={() => void copyError()} className="blog-btn mt-3"><Copy className="h-3.5 w-3.5" />{copied ? 'Copied' : 'Copy details'}</button></div>}
                          <div className="grid gap-4 sm:grid-cols-2"><label className="space-y-1.5 text-xs font-semibold">Category<select value={category} onChange={(event) => setCategory(event.target.value as SafetyReportCategory)} className={control} data-testid="select-report-category">{categories.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label><label className="space-y-1.5 text-xs font-semibold">Your name<input required maxLength={160} value={name} onChange={(event) => setName(event.target.value)} className={control} autoComplete="name" data-testid="input-report-name" /></label></div>
                          <label className="block space-y-1.5 text-xs font-semibold">Suspicious URL <span className="font-normal text-muted-foreground">(optional; we will not open it)</span><input type="text" maxLength={2048} value={suspiciousUrl} onChange={(event) => setSuspiciousUrl(event.target.value)} className={control} autoComplete="off" data-testid="input-report-url" /><span className="block text-[10px] font-normal leading-4 text-muted-foreground">Submitted as plain text only. Do not include wallet recovery phrases, private keys or passwords.</span></label>
                          <label className="block space-y-1.5 text-xs font-semibold">Description<textarea required rows={5} maxLength={8000} value={description} onChange={(event) => setDescription(event.target.value)} className={control} data-testid="input-report-description" /><span className="block text-right text-[10px] font-normal text-muted-foreground">{description.length} / 8,000</span></label>
                          <label className="flex min-h-16 cursor-pointer items-center gap-3 rounded-xl border border-dashed border-border bg-background/60 px-4 py-3 text-xs"><FileImage className="h-5 w-5 shrink-0 text-primary" /><span className="min-w-0"><strong className="block truncate">{file?.name ?? 'Attach screenshot evidence (optional)'}</strong><span className="mt-1 block text-muted-foreground">PNG, JPEG or WebP · up to 5 MiB. Evidence is private to authorized reviewers.</span></span><input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => setFile(event.target.files?.[0] ?? null)} className="sr-only" data-testid="input-report-evidence" /></label>
                          <button type="submit" disabled={busy} aria-busy={busy} className="blog-btn-primary w-full sm:w-auto" data-testid="button-submit-safety-report">{busy ? 'Sending securely…' : 'Submit private report'}</button>
                        </form>}
                </section>}
              </>}
      </div>
    </div>
    <footer className="border-t border-border/70 bg-muted/30 px-5 py-8 text-center text-xs leading-6 text-muted-foreground">Airdrop Launchpad provides campaign information, not financial advice. Always verify destinations independently and never share wallet secrets.</footer>
  </main>;
}
