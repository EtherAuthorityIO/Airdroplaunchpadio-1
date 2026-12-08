import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, ArrowUpRight, Copy, FileImage, Plus, Save, ShieldCheck, Trash2 } from 'lucide-react';
import {
  getGetAdminSafetyGuideDraftQueryKey, getGetPublicSafetyGuideQueryKey, getListAdminFaqsQueryKey,
  getListPublicFaqsQueryKey, useGetAdminSafetyGuideDraft, useUpdateAdminSafetyGuideMetadata,
  useCreateAdminSafetyGuideSection, useUpdateAdminSafetyGuideSection, useDeleteAdminSafetyGuideSection,
  useReorderAdminSafetyGuideSections, useCreateAdminSafetyGuideWarning, useUpdateAdminSafetyGuideWarning,
  useDeleteAdminSafetyGuideWarning, useReorderAdminSafetyGuideWarnings, useListAdminFaqs,
  useSetAdminSafetyGuideFaqs, useRequestAdminSafetyGuideMediaUpload, usePublishAdminSafetyGuide,
  useUnpublishAdminSafetyGuide,
} from '@workspace/api-client-react';
import type { AdminSafetyGuideSection, PublicFaq, SafetyGuideSectionInput, SafetyGuideWarning, SafetyGuideWarningInput, SafetyWarningSeverity } from '@workspace/api-client-react';
import { safeErrorDetails } from '@/lib/error-feedback';
import { AdminGuidance } from '@/components/admin-guidance';

const field = 'blog-input';
const button = 'blog-btn';
const primary = 'blog-btn-primary';
const icons = ['shield-check', 'wallet', 'link', 'search-check', 'key-round', 'alert-triangle', 'messages-square', 'globe', 'lock', 'file-check', 'circle-help', 'fingerprint', 'clipboard-check', 'life-buoy', 'link-2-off', 'layers-3', 'user-round-shield'];
type SectionForm = { heading: string; body: string; iconKey: string; imageAlt: string; active: boolean; iconFile: File | null; imageFile: File | null };
type WarningForm = { title: string; body: string; severity: SafetyWarningSeverity; active: boolean };
const blankSection = (): SectionForm => ({ heading: '', body: '', iconKey: 'shield-check', imageAlt: '', active: true, iconFile: null, imageFile: null });
const blankWarning = (): WarningForm => ({ title: '', body: '', severity: 'warning', active: true });
const label = (value: string) => value.replaceAll('_', ' ');

export default function AdminSafetyGuideManagement() {
  const client = useQueryClient();
  const guideQuery = useGetAdminSafetyGuideDraft({ query: { queryKey: getGetAdminSafetyGuideDraftQueryKey() } });
  const faqQuery = useListAdminFaqs({ query: { queryKey: getListAdminFaqsQueryKey() } });
  const metadataSave = useUpdateAdminSafetyGuideMetadata();
  const sectionCreate = useCreateAdminSafetyGuideSection();
  const sectionUpdate = useUpdateAdminSafetyGuideSection();
  const sectionDelete = useDeleteAdminSafetyGuideSection();
  const sectionReorder = useReorderAdminSafetyGuideSections();
  const warningCreate = useCreateAdminSafetyGuideWarning();
  const warningUpdate = useUpdateAdminSafetyGuideWarning();
  const warningDelete = useDeleteAdminSafetyGuideWarning();
  const warningReorder = useReorderAdminSafetyGuideWarnings();
  const faqSave = useSetAdminSafetyGuideFaqs();
  const mediaUpload = useRequestAdminSafetyGuideMediaUpload();
  const publish = usePublishAdminSafetyGuide();
  const unpublish = useUnpublishAdminSafetyGuide();
  const guide = guideQuery.data;
  const sections = useMemo(() => [...(guide?.sections ?? [])].sort((a, b) => a.sortOrder - b.sortOrder), [guide?.sections]);
  const warnings = useMemo(() => [...(guide?.warnings ?? [])].sort((a, b) => a.sortOrder - b.sortOrder), [guide?.warnings]);
  const faqs = useMemo(() => [...(faqQuery.data?.items ?? [])].sort((a, b) => a.sortOrder - b.sortOrder), [faqQuery.data?.items]);
  const [title, setTitle] = useState('');
  const [metaDescription, setMetaDescription] = useState('');
  const [metadataReady, setMetadataReady] = useState(false);
  const [sectionEdit, setSectionEdit] = useState<AdminSafetyGuideSection | null>(null);
  const [sectionDraft, setSectionDraft] = useState<SectionForm>(blankSection);
  const [warningEdit, setWarningEdit] = useState<SafetyGuideWarning | null>(null);
  const [warningDraft, setWarningDraft] = useState<WarningForm>(blankWarning);
  const [selectedFaqs, setSelectedFaqs] = useState<string[]>([]);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [sectionUploadPending, setSectionUploadPending] = useState(false);
  const busy = sectionUploadPending || metadataSave.isPending || sectionCreate.isPending || sectionUpdate.isPending || sectionDelete.isPending || sectionReorder.isPending || warningCreate.isPending || warningUpdate.isPending || warningDelete.isPending || warningReorder.isPending || faqSave.isPending || mediaUpload.isPending || publish.isPending || unpublish.isPending;

  if (guide && !metadataReady) {
    setTitle(guide.title);
    setMetaDescription(guide.metaDescription);
    setSelectedFaqs(guide.faqs.map((faq) => faq.id));
    setMetadataReady(true);
  }
  const refresh = async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: getGetAdminSafetyGuideDraftQueryKey() }),
      client.invalidateQueries({ queryKey: getGetPublicSafetyGuideQueryKey() }),
      client.invalidateQueries({ queryKey: getListAdminFaqsQueryKey() }),
      client.invalidateQueries({ queryKey: getListPublicFaqsQueryKey() }),
    ]);
  };
  const fail = (message: string, cause: unknown) => { setStatus(message); setError(safeErrorDetails(cause)); };
  const run = async (action: () => Promise<unknown>, success: string) => {
    setStatus('Saving changes…'); setError('');
    try { await action(); await refresh(); setStatus(success); }
    catch (cause) { fail('The change could not be saved. Your draft remains available.', cause); }
  };
  const copyError = async () => {
    try { await navigator.clipboard.writeText(error); setCopied(true); window.setTimeout(() => setCopied(false), 1500); }
    catch { setStatus('Clipboard unavailable. Select the error details and copy them manually.'); }
  };
  const editSection = (item?: AdminSafetyGuideSection) => {
    setSectionEdit(item ?? null);
    setSectionDraft(item ? { heading: item.heading, body: item.body, iconKey: item.iconPath ? 'custom' : item.iconKey ?? 'shield-check', imageAlt: item.imageAlt ?? '', active: item.active, iconFile: null, imageFile: null } : blankSection());
    setStatus(''); setError('');
  };
  const saveSection = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSectionUploadPending(true);
    let iconPath = sectionEdit?.iconPath ?? null, imagePath = sectionEdit?.imagePath ?? null;
    const uploadImage = async (file: File) => {
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size < 1 || file.size > 5 * 1024 * 1024) {
        throw new Error('Choose a PNG, JPEG or WebP image no larger than 5 MiB.');
      }
      const upload = await mediaUpload.mutateAsync({ data: { name: file.name, contentType: file.type as 'image/png' | 'image/jpeg' | 'image/webp', size: file.size } });
      const response = await fetch(upload.uploadURL, { method: 'PUT', headers: { 'Content-Type': file.type }, body: file });
      if (!response.ok) throw new Error(`Guide media upload failed with status ${response.status}.`);
      return upload.objectPath;
    };
    try {
      if (sectionDraft.iconKey === 'custom' && !sectionDraft.iconFile && !iconPath) { setStatus('Choose an image for the custom icon.'); return; }
      if (sectionDraft.iconFile) iconPath = await uploadImage(sectionDraft.iconFile);
      else if (sectionDraft.iconKey !== 'custom') iconPath = null;
      if (sectionDraft.imageFile) imagePath = await uploadImage(sectionDraft.imageFile);
      const input: SafetyGuideSectionInput = {
        heading: sectionDraft.heading.trim(), body: sectionDraft.body.trim(), iconKey: sectionDraft.iconKey === 'custom' ? null : sectionDraft.iconKey || null,
        iconPath, imagePath, imageAlt: sectionDraft.imageAlt.trim() || null, active: sectionDraft.active, sortOrder: sectionEdit?.sortOrder ?? sections.length,
      };
      if (!input.heading || !input.body) { setStatus('Section heading and body are required.'); return; }
      await run(() => sectionEdit
        ? sectionUpdate.mutateAsync({ sectionId: sectionEdit.id, data: { ...input, expectedVersion: sectionEdit.version } })
        : sectionCreate.mutateAsync({ data: input }), sectionEdit ? 'Guide section saved to draft.' : 'Guide section added to draft.');
      setSectionEdit(null); setSectionDraft(blankSection());
    } catch (cause) { fail('Section or image upload could not be saved.', cause); }
    finally { setSectionUploadPending(false); }
  };
  const saveWarning = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const input: SafetyGuideWarningInput = { title: warningDraft.title.trim(), body: warningDraft.body.trim(), severity: warningDraft.severity, active: warningDraft.active, sortOrder: warningEdit?.sortOrder ?? warnings.length };
    if (!input.title || !input.body) { setStatus('Warning title and body are required.'); return; }
    await run(() => warningEdit
      ? warningUpdate.mutateAsync({ warningId: warningEdit.id, data: { ...input, expectedVersion: warningEdit.version } })
      : warningCreate.mutateAsync({ data: input }), warningEdit ? 'Warning saved to draft.' : 'Warning added to draft.');
    setWarningEdit(null); setWarningDraft(blankWarning());
  };
  const removeSection = async (item: AdminSafetyGuideSection) => {
    if (window.confirm(`Delete guide section “${item.heading}”?`)) await run(() => sectionDelete.mutateAsync({ sectionId: item.id }), 'Guide section removed from draft.');
  };
  const removeWarning = async (item: SafetyGuideWarning) => {
    if (window.confirm(`Delete warning “${item.title}”?`)) await run(() => warningDelete.mutateAsync({ warningId: item.id }), 'Warning removed from draft.');
  };
  const move = async (kind: 'section' | 'warning', index: number, direction: -1 | 1) => {
    if (kind === 'section') {
      const next = [...sections], destination = index + direction;
      if (destination < 0 || destination >= next.length) return;
      [next[index], next[destination]] = [next[destination], next[index]];
      await run(() => sectionReorder.mutateAsync({ data: { items: next.map((item, sortOrder) => ({ id: item.id, sortOrder, expectedVersion: item.version })) } }), 'Section order saved to draft.');
    } else {
      const next = [...warnings], destination = index + direction;
      if (destination < 0 || destination >= next.length) return;
      [next[index], next[destination]] = [next[destination], next[index]];
      await run(() => warningReorder.mutateAsync({ data: { items: next.map((item, sortOrder) => ({ id: item.id, sortOrder, expectedVersion: item.version })) } }), 'Warning order saved to draft.');
    }
  };
  const saveFaqs = async () => {
    const ordered = selectedFaqs.map((faqId, sortOrder) => ({ faqId, sortOrder }));
    await run(() => faqSave.mutateAsync({ data: { items: ordered } }), 'FAQ selection saved to draft.');
  };

  return <section className="mt-6 space-y-5" data-testid="section-admin-safety-guide">
    <header className="overflow-hidden rounded-2xl bg-[#173f45] text-[#f3f4e8]"><div className="grid-field relative flex flex-wrap items-end justify-between gap-5 p-6 sm:p-8"><div><p className="font-mono text-[10px] uppercase tracking-[.18em] text-[#b2d3c9]">Airdrop Launchpad / trust & safety</p><h2 className="font-display mt-2 text-3xl font-bold">Safety guide management</h2><p className="mt-2 max-w-2xl text-sm leading-6 text-[#d1e1d9]">Edit the private draft, review the full page, then publish deliberately. Draft changes do not appear publicly until published.</p></div><span className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 font-mono text-[10px] text-[#d1e1d9]"><ShieldCheck className="h-4 w-4" />{guide?.isPublished ? 'Currently published' : 'Private draft'}</span></div></header>
    <AdminGuidance
      purpose="Prepare the safety guide draft by managing page metadata, guidance sections, warnings, and selected shared FAQs."
      scope="Edits remain in the private draft; visitors see the draft only after the existing Publish guide action."
      confirm="Save each metadata, section, warning, or FAQ change with its own action. Preview the draft, then use Publish or Unpublish to change its public state."
    />
    {status && <div role={error ? 'alert' : 'status'} aria-live="polite" className={`rounded-xl border p-4 ${error ? 'border-destructive/25 bg-destructive/[.04]' : 'border-primary/20 bg-primary/[.04]'}`} data-testid="status-admin-safety-guide"><div className="flex flex-wrap justify-between gap-3"><p className="text-sm font-semibold">{status}</p>{error && <button type="button" onClick={() => void copyError()} className={button}><Copy className="h-3.5 w-3.5" />{copied ? 'Copied' : 'Copy details'}</button>}</div>{error && <pre className="mt-3 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-background p-3 font-mono text-[11px]">{error}</pre>}</div>}
    {guideQuery.isLoading ? <div role="status" aria-label="Loading safety guide draft" className="space-y-3"><div className="skeleton h-24 rounded-xl" /><div className="skeleton h-48 rounded-xl" /><div className="skeleton h-48 rounded-xl" /></div>
      : guideQuery.isError ? <div role="alert" className="rounded-xl border border-destructive/20 p-5 text-sm text-destructive">Safety guide draft could not be loaded. <button type="button" onClick={() => guideQuery.refetch()} className="font-bold underline">Retry</button></div>
        : guide && <>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4"><div><p className="text-sm font-bold">{guide.isPublished ? 'Public guide is currently published' : 'Guide is not published'}</p><p className="mt-1 text-xs text-muted-foreground">Draft version {guide.draftVersion}{guide.publishedAt ? ` · Published ${new Date(guide.publishedAt).toLocaleString()}` : ''}</p></div><div className="flex flex-wrap gap-2"><a href="/stay-safe/preview" target="_blank" rel="noopener noreferrer" className={button} data-testid="link-safety-guide-preview">Private full-page preview <ArrowUpRight className="h-3.5 w-3.5" /></a>{guide.isPublished ? <button type="button" disabled={busy} onClick={() => { if (window.confirm('Unpublish the current safety guide?')) void run(() => unpublish.mutateAsync({ data: { expectedVersion: guide.draftVersion } }), 'Safety guide unpublished.'); }} className={button} data-testid="button-unpublish-safety-guide">Unpublish guide</button> : <button type="button" disabled={busy} onClick={() => { if (window.confirm('Publish the current safety guide draft for visitors?')) void run(() => publish.mutateAsync({ data: { expectedVersion: guide.draftVersion } }), 'Safety guide published.'); }} className={primary} data-testid="button-publish-safety-guide">Publish guide</button>}</div></div>
          <form onSubmit={(event) => { event.preventDefault(); if (!guide) return; void run(() => metadataSave.mutateAsync({ data: { title: title.trim(), metaDescription: metaDescription.trim(), expectedVersion: guide.draftVersion } }), 'Guide metadata saved to draft.'); }} className="rounded-2xl border border-card-border bg-card p-5 shadow-sm sm:p-6" data-testid="form-safety-guide-metadata">
            <h3 className="font-display text-xl font-bold">Page metadata</h3><p className="mt-1 text-xs text-muted-foreground">The title and search description are saved to the draft and take effect publicly only after publishing.</p>
            <div className="mt-4 grid gap-4"><label className="space-y-1.5 text-xs font-semibold">Guide title<input required maxLength={180} value={title} onChange={(event) => setTitle(event.target.value)} className={field} data-testid="input-safety-guide-title" /></label><label className="space-y-1.5 text-xs font-semibold">SEO meta description<textarea required maxLength={320} rows={3} value={metaDescription} onChange={(event) => setMetaDescription(event.target.value)} className={field} data-testid="input-safety-guide-description" /></label></div><button type="submit" disabled={busy} className={`${primary} mt-4`} data-testid="button-save-safety-guide-metadata"><Save className="h-4 w-4" />Save draft metadata</button>
          </form>
          <div className="grid gap-5 xl:grid-cols-2">
            <section className="rounded-2xl border border-card-border bg-card p-5 shadow-sm" aria-labelledby="safety-sections-title">
              <div className="flex items-center justify-between gap-3"><div><p className="font-mono text-[9px] uppercase tracking-[.15em] text-primary">Editorial content</p><h3 id="safety-sections-title" className="font-display text-xl font-bold">Guide sections</h3></div><button type="button" onClick={() => editSection()} disabled={busy} className={primary}><Plus className="h-4 w-4" />Add section</button></div>
              {sections.length ? <ol className="mt-4 divide-y divide-border/70">{sections.map((item, index) => <li key={item.id} className="flex flex-wrap items-center gap-3 py-3" data-testid={`admin-safety-section-${item.id}`}><span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-muted font-mono text-xs">{index + 1}</span><div className="min-w-0 flex-1"><p className="truncate text-sm font-bold">{item.heading}</p><p className="mt-1 text-[10px] text-muted-foreground">{item.active ? 'Active' : 'Inactive'} · {item.iconKey ?? 'no icon'} · v{item.version}</p></div><div className="flex gap-1"><button type="button" onClick={() => editSection(item)} className={button}>Edit</button><button type="button" aria-label={`Move ${item.heading} up`} onClick={() => void move('section', index, -1)} disabled={busy || index === 0} className="blog-btn !min-h-9 !px-2"><ArrowUp className="h-4 w-4" /></button><button type="button" aria-label={`Move ${item.heading} down`} onClick={() => void move('section', index, 1)} disabled={busy || index === sections.length - 1} className="blog-btn !min-h-9 !px-2"><ArrowDown className="h-4 w-4" /></button><button type="button" aria-label={`Delete ${item.heading}`} onClick={() => void removeSection(item)} disabled={busy} className="blog-btn !min-h-9 !px-2 text-destructive"><Trash2 className="h-4 w-4" /></button></div></li>)}</ol> : <p className="mt-5 rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">No sections yet. Add the first piece of guidance.</p>}
              <form onSubmit={saveSection} className="mt-5 space-y-3 border-t border-border/70 pt-5" data-testid="form-safety-section">
                <h4 className="text-sm font-bold">{sectionEdit ? 'Edit section' : 'New section'}</h4><label className="block space-y-1 text-xs font-semibold">Heading<input required maxLength={180} value={sectionDraft.heading} onChange={(event) => setSectionDraft({ ...sectionDraft, heading: event.target.value })} className={field} /></label><label className="block space-y-1 text-xs font-semibold">Body<textarea required maxLength={24000} rows={6} value={sectionDraft.body} onChange={(event) => setSectionDraft({ ...sectionDraft, body: event.target.value })} className={field} /></label>
                 <div className="grid gap-3 sm:grid-cols-2"><label className="space-y-1 text-xs font-semibold">Icon catalog<select value={sectionDraft.iconKey} onChange={(event) => setSectionDraft({ ...sectionDraft, iconKey: event.target.value, iconFile: null })} className={field}>{icons.map((key) => <option key={key} value={key}>{label(key)}</option>)}<option value="custom">Custom image icon</option></select></label><label className="space-y-1 text-xs font-semibold">Image alt text<input maxLength={300} value={sectionDraft.imageAlt} onChange={(event) => setSectionDraft({ ...sectionDraft, imageAlt: event.target.value })} className={field} /></label></div>
                 {sectionDraft.iconKey === 'custom' && <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-border p-3 text-xs"><FileImage className="h-5 w-5 text-primary" /><span>{sectionDraft.iconFile?.name ?? (sectionEdit?.iconPath ? 'Replace custom icon' : 'Upload custom icon')}<span className="mt-1 block text-muted-foreground">PNG, JPEG or WebP · up to 5 MiB. Uploaded media remains private until publish.</span></span><input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => setSectionDraft({ ...sectionDraft, iconFile: event.target.files?.[0] ?? null })} className="sr-only" /></label>}
                 <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-border p-3 text-xs"><FileImage className="h-5 w-5 text-primary" /><span>{sectionDraft.imageFile?.name ?? (sectionEdit?.imagePath ? 'Replace section image' : 'Upload section image')}<span className="mt-1 block text-muted-foreground">PNG, JPEG or WebP · up to 5 MiB. Uploaded media remains private until publish.</span></span><input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => setSectionDraft({ ...sectionDraft, imageFile: event.target.files?.[0] ?? null })} className="sr-only" /></label>
                <label className="inline-flex min-h-9 items-center gap-2 text-xs font-semibold"><input type="checkbox" checked={sectionDraft.active} onChange={(event) => setSectionDraft({ ...sectionDraft, active: event.target.checked })} />Active in guide</label><div className="flex gap-2"><button type="submit" disabled={busy} className={primary}>{busy ? 'Saving…' : sectionEdit ? 'Save section' : 'Create section'}</button>{sectionEdit && <button type="button" onClick={() => editSection()} className={button}>Cancel</button>}</div>
              </form>
            </section>
            <section className="rounded-2xl border border-card-border bg-card p-5 shadow-sm" aria-labelledby="safety-warnings-title">
              <div className="flex items-center justify-between gap-3"><div><p className="font-mono text-[9px] uppercase tracking-[.15em] text-primary">Callouts</p><h3 id="safety-warnings-title" className="font-display text-xl font-bold">Warnings</h3></div><button type="button" onClick={() => { setWarningEdit(null); setWarningDraft(blankWarning()); }} disabled={busy} className={primary}><Plus className="h-4 w-4" />Add warning</button></div>
              {warnings.length ? <ol className="mt-4 divide-y divide-border/70">{warnings.map((item, index) => <li key={item.id} className="flex flex-wrap items-center gap-3 py-3" data-testid={`admin-safety-warning-${item.id}`}><span className="grid h-8 w-8 place-items-center rounded-lg bg-amber-100 font-mono text-xs text-amber-900">{index + 1}</span><div className="min-w-0 flex-1"><p className="truncate text-sm font-bold">{item.title}</p><p className="mt-1 text-[10px] text-muted-foreground">{label(item.severity)} · {item.active ? 'Active' : 'Inactive'} · v{item.version}</p></div><div className="flex gap-1"><button type="button" onClick={() => { setWarningEdit(item); setWarningDraft({ title: item.title, body: item.body, severity: item.severity, active: item.active }); }} className={button}>Edit</button><button type="button" aria-label={`Move ${item.title} up`} onClick={() => void move('warning', index, -1)} disabled={busy || index === 0} className="blog-btn !min-h-9 !px-2"><ArrowUp className="h-4 w-4" /></button><button type="button" aria-label={`Move ${item.title} down`} onClick={() => void move('warning', index, 1)} disabled={busy || index === warnings.length - 1} className="blog-btn !min-h-9 !px-2"><ArrowDown className="h-4 w-4" /></button><button type="button" aria-label={`Delete ${item.title}`} onClick={() => void removeWarning(item)} disabled={busy} className="blog-btn !min-h-9 !px-2 text-destructive"><Trash2 className="h-4 w-4" /></button></div></li>)}</ol> : <p className="mt-5 rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">No warning callouts have been added.</p>}
              <form onSubmit={saveWarning} className="mt-5 space-y-3 border-t border-border/70 pt-5" data-testid="form-safety-warning"><h4 className="text-sm font-bold">{warningEdit ? 'Edit warning' : 'New warning'}</h4><label className="block space-y-1 text-xs font-semibold">Title<input required maxLength={180} value={warningDraft.title} onChange={(event) => setWarningDraft({ ...warningDraft, title: event.target.value })} className={field} /></label><label className="block space-y-1 text-xs font-semibold">Body<textarea required maxLength={3000} rows={4} value={warningDraft.body} onChange={(event) => setWarningDraft({ ...warningDraft, body: event.target.value })} className={field} /></label><label className="block space-y-1 text-xs font-semibold">Severity<select value={warningDraft.severity} onChange={(event) => setWarningDraft({ ...warningDraft, severity: event.target.value as SafetyWarningSeverity })} className={field}><option value="critical">Critical</option><option value="warning">Warning</option><option value="info">Information</option></select></label><label className="inline-flex min-h-9 items-center gap-2 text-xs font-semibold"><input type="checkbox" checked={warningDraft.active} onChange={(event) => setWarningDraft({ ...warningDraft, active: event.target.checked })} />Active in guide</label><div className="flex gap-2"><button type="submit" disabled={busy} className={primary}>{warningEdit ? 'Save warning' : 'Create warning'}</button>{warningEdit && <button type="button" onClick={() => { setWarningEdit(null); setWarningDraft(blankWarning()); }} className={button}>Cancel</button>}</div></form>
            </section>
          </div>
          <section className="rounded-2xl border border-card-border bg-card p-5 shadow-sm sm:p-6" aria-labelledby="safety-faq-selection-title">
            <div className="flex flex-wrap items-end justify-between gap-3"><div><p className="font-mono text-[9px] uppercase tracking-[.15em] text-primary">Shared FAQ records</p><h3 id="safety-faq-selection-title" className="font-display text-xl font-bold">Select answers for this guide</h3><p className="mt-1 text-xs text-muted-foreground">Choose existing Admin FAQ identities and set their display order by selection order.</p></div><button type="button" disabled={busy} onClick={() => void saveFaqs()} className={primary}>Save FAQ selection</button></div>
            {faqQuery.isLoading ? <div role="status" className="mt-4 space-y-2"><div className="skeleton h-14 rounded-lg" /><div className="skeleton h-14 rounded-lg" /></div> : faqQuery.isError ? <div role="alert" className="mt-4 text-sm text-destructive">Shared FAQs could not load. <button type="button" onClick={() => faqQuery.refetch()} className="underline">Retry</button></div> : !faqs.length ? <p className="mt-4 rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">No shared FAQ records are available to select.</p> : <ul className="mt-4 divide-y divide-border/70">{faqs.map((faq: PublicFaq) => <li key={faq.id} className="flex items-start gap-3 py-3"><input id={`safety-faq-${faq.id}`} type="checkbox" checked={selectedFaqs.includes(faq.id)} onChange={(event) => setSelectedFaqs((current) => event.target.checked ? [...current, faq.id] : current.filter((id) => id !== faq.id))} className="mt-1" /><label htmlFor={`safety-faq-${faq.id}`} className="min-w-0 flex-1 cursor-pointer"><span className="block text-sm font-semibold">{faq.question}</span><span className="mt-1 block text-xs text-muted-foreground">{faq.category} · {faq.active ? 'active' : 'inactive'}</span></label></li>)}</ul>}
          </section>
          <p className="text-center text-[10px] leading-5 text-muted-foreground">Media object paths are never shown to visitors. Every edit remains in the private draft until the publish action is confirmed.</p>
        </>}
  </section>;
}
