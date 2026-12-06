import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  CalendarClock, Check, ExternalLink, Eye, FileText, Image as ImageIcon, LoaderCircle, Monitor, RefreshCw, Rocket, Save, Search, Smartphone, Tablet, Trash2, Undo2, X,
} from 'lucide-react';
import {
  getGetAdminBlogAnalyticsQueryKey, getGetAdminBlogPostQueryKey, getGetAdminBlogPreviewQueryKey, getListAdminBlogPostsQueryKey,
  useCreateAdminBlogPost, useDeleteAdminBlogPost, useGetAdminBlogPost, useGetAdminBlogPreview, useUpdateAdminBlogPost,
} from '@workspace/api-client-react';
import type { BlogCategory, BlogMedia, BlogPostDetail, BlogPostInputStatus } from '@workspace/api-client-react';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import RichEditor from './rich-editor';
import BannerPanel, { BannerPreview } from './banner-panel';
import SeoPanel from './seo-panel';
import { Callout, type Tone } from './feedback';
import { useBlogMediaUpload } from './use-blog-media-upload';
import {
  STATUS_LABEL, classifySaveError, draftFromPost, draftSignature, draftToInput, emptyDraft, errorStatus, fmtDateTime, htmlHasContent, localInputToIso,
  parseTags, safeErrorDetails, slugify, timezoneLabel, validateDraft, type BlogDraft, type FieldErrors,
} from './blog-utils';

type EditorTab = 'article' | 'banner' | 'seo' | 'preview';
interface Notice { tone: Tone; title: string; body?: string; details?: string }

export const STATUS_STYLE: Record<BlogPostInputStatus, string> = {
  draft: 'bg-muted text-muted-foreground', scheduled: 'bg-[#fdf6dc] text-[#6b5510]', published: 'bg-[#e4f2ec] text-[#174a3b]', unpublished: 'bg-[#fbecee] text-[#7d1f2c]',
};

function Switch({ checked, onChange, label, hint, testId }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint: string; testId: string }) {
  return <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className="flex w-full items-center justify-between gap-3 rounded-lg px-1 py-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid={testId}>
    <span><span className="block text-xs font-semibold">{label}</span><span className="block text-[10px] text-muted-foreground">{hint}</span></span>
    <span className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${checked ? 'bg-primary' : 'bg-input'}`}><span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-[22px]' : 'translate-x-0.5'}`} /></span>
  </button>;
}

function FieldError({ message, id }: { message?: string; id: string }) {
  return message ? <span id={id} role="alert" className="mt-1 block text-[11px] font-semibold text-destructive">{message}</span> : null;
}

export interface PostEditorProps {
  initialPostId: string | null;
  categories: BlogCategory[];
  defaultAuthor: string;
  onIdAssigned: (id: string) => void;
  onDirtyChange: (dirty: boolean) => void;
  onClose: () => void;
  onDeleted: () => void;
  onManageCategories: () => void;
}

export default function PostEditor({ initialPostId, categories, defaultAuthor, onIdAssigned, onDirtyChange, onClose, onDeleted, onManageCategories }: PostEditorProps) {
  const client = useQueryClient();
  const [postId, setPostId] = useState<string | null>(initialPostId);
  const [draft, setDraft] = useState<BlogDraft>(() => emptyDraft(defaultAuthor));
  const [baseline, setBaseline] = useState(() => draftSignature(emptyDraft(defaultAuthor)));
  const [initialized, setInitialized] = useState(!initialPostId);
  const [editorKey, setEditorKey] = useState(0);
  const [media, setMedia] = useState<BlogMedia[]>([]);
  const [saved, setSaved] = useState<Pick<BlogPostDetail, 'status' | 'slug' | 'isActive' | 'updatedAt' | 'publishedAt' | 'views' | 'version'> | null>(null);
  const [tab, setTab] = useState<EditorTab>('article');
  const [notice, setNotice] = useState<Notice | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const [serverErrors, setServerErrors] = useState<FieldErrors>({});
  const [conflict, setConflict] = useState(false);
  const [saving, setSaving] = useState<null | string>(null);
  const [tagInput, setTagInput] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [device, setDevice] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');
  const version = useRef<number | undefined>(undefined);
  const initializedFor = useRef<string | null>(initialPostId ? null : 'new');

  const detail = useGetAdminBlogPost(postId ?? '', { query: { enabled: Boolean(postId), queryKey: getGetAdminBlogPostQueryKey(postId ?? '') } });
  const preview = useGetAdminBlogPreview(postId ?? '', { query: { enabled: Boolean(postId) && tab === 'preview', queryKey: getGetAdminBlogPreviewQueryKey(postId ?? ''), staleTime: 0 } });
  const create = useCreateAdminBlogPost({ mutation: { meta: { suppressGlobalError: true } } });
  const update = useUpdateAdminBlogPost({ mutation: { meta: { suppressGlobalError: true } } });
  const remove = useDeleteAdminBlogPost({ mutation: { meta: { suppressGlobalError: true } } });
  const bannerUpload = useBlogMediaUpload('banner');
  const inlineUpload = useBlogMediaUpload('inline');
  const socialUpload = useBlogMediaUpload('social');

  const applyServer = useCallback((post: BlogPostDetail) => {
    const next = draftFromPost(post);
    version.current = post.version;
    setDraft(next);
    setBaseline(draftSignature(next));
    setMedia(mergeMedia(post.media ?? [], [post.banner, post.socialImage]));
    setSaved({ status: post.status, slug: post.slug, isActive: post.isActive, updatedAt: post.updatedAt, publishedAt: post.publishedAt, views: post.views, version: post.version });
    setEditorKey((k) => k + 1);
    setInitialized(true);
  }, []);

  // Initialise once per post id; later refetches never overwrite in-progress edits.
  useEffect(() => {
    if (detail.data && postId && initializedFor.current !== postId) {
      initializedFor.current = postId;
      applyServer(detail.data);
    }
  }, [detail.data, postId, applyServer]);

  const dirty = initialized && draftSignature(draft) !== baseline;
  const onDirtyRef = useRef(onDirtyChange);
  onDirtyRef.current = onDirtyChange;
  useEffect(() => { onDirtyRef.current(dirty); }, [dirty]);
  // Quick list actions may update this same post. Refresh a clean editor, but
  // never replace unsaved text when a newer server version arrives.
  useEffect(() => {
    if (!dirty && detail.data && initializedFor.current === postId && detail.data.version !== version.current) {
      applyServer(detail.data);
    }
  }, [detail.data, dirty, postId, applyServer]);
  useEffect(() => {
    if (!dirty) return;
    const handler = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  const bannerMedia = media.find((m) => m.id === draft.bannerMediaId) ?? null;
  const clientErrors = useMemo(() => validateDraft(draft, { bannerConfirmed: Boolean(bannerMedia) }), [draft, bannerMedia]);
  const errors: FieldErrors = { ...(showErrors ? clientErrors : {}), ...serverErrors };
  const set = useCallback((patch: Partial<BlogDraft>) => {
    setDraft((current) => {
      const next = { ...current, ...patch };
      if (patch.title !== undefined && !current.slugTouched) next.slug = slugify(patch.title);
      return next;
    });
    if ('slug' in patch) setServerErrors((e) => ({ ...e, slug: undefined }));
  }, []);

  const afterWrite = async (post: BlogPostDetail) => {
    client.setQueryData(getGetAdminBlogPostQueryKey(post.id), post);
    await Promise.all([
      client.invalidateQueries({ queryKey: getListAdminBlogPostsQueryKey() }),
      client.invalidateQueries({ queryKey: getGetAdminBlogAnalyticsQueryKey() }),
      client.invalidateQueries({ queryKey: getGetAdminBlogPreviewQueryKey(post.id) }),
    ]);
  };

  const recordSaved = (post: BlogPostDetail, savedDraft: BlogDraft) => {
    version.current = post.version;
    const confirmed = { ...savedDraft, status: post.status };
    setDraft((current) => draftSignature(current) === draftSignature(savedDraft) ? confirmed : { ...current, status: post.status });
    setBaseline(draftSignature(confirmed));
    setMedia((m) => mergeMedia(m, [...(post.media ?? []), post.banner, post.socialImage]));
    setSaved({ status: post.status, slug: post.slug, isActive: post.isActive, updatedAt: post.updatedAt, publishedAt: post.publishedAt, views: post.views, version: post.version });
  };

  const handleSaveError = (error: unknown, target: BlogDraft) => {
    const kind = classifySaveError(error);
    const details = safeErrorDetails(error);
    if (kind === 'slug') {
      setServerErrors({ slug: `“${target.slug}” is already used by another post. Choose a different URL slug.` });
      setTab('article');
      setNotice({ tone: 'error', title: 'That URL slug is already taken.', body: 'Every article needs its own address. Your edits are still here — change the slug and save again.', details });
    } else if (kind === 'conflict') {
      setConflict(true);
      setNotice({ tone: 'error', title: 'This post was changed somewhere else since you opened it.', body: 'Nothing was overwritten. Keep your edits and save over the newer version, or reload the latest saved copy.', details });
    } else {
      setNotice({ tone: 'error', title: kind === 'validation' ? 'The server rejected these changes.' : 'Changes could not be saved.', body: 'Your edits remain in the editor. Correct the issue or retry.', details });
    }
  };

  /** Creates the post the first time; the server returns the real id used for uploads and preview. */
  const persist = async (target: BlogDraft, label: string): Promise<BlogPostDetail | null> => {
    setSaving(label);
    setNotice({ tone: 'pending', title: `${label}…` });
    setServerErrors({});
    try {
      const post = postId
        ? await update.mutateAsync({ postId, data: draftToInput(target, version.current) })
        : await create.mutateAsync({ data: draftToInput(target) });
      if (!postId) {
        initializedFor.current = post.id;
        setPostId(post.id);
        onIdAssigned(post.id);
      }
      setConflict(false);
      recordSaved(post, target);
      await afterWrite(post);
      return post;
    } catch (error) {
      handleSaveError(error, target);
      return null;
    } finally {
      setSaving(null);
    }
  };

  const save = async (status?: BlogPostInputStatus) => {
    const target = status ? { ...draft, status } : draft;
    const found = validateDraft(target, { bannerConfirmed: Boolean(media.find((m) => m.id === target.bannerMediaId)) });
    if (Object.keys(found).length) {
      setShowErrors(true);
      const first = Object.keys(found)[0];
      setTab(first === 'banner' ? 'banner' : first === 'canonicalUrl' ? 'seo' : 'article');
      setNotice({ tone: 'error', title: `${Object.keys(found).length} item${Object.keys(found).length > 1 ? 's' : ''} need attention before ${status === 'published' ? 'publishing' : status === 'scheduled' ? 'scheduling' : 'saving'}.`, body: Object.values(found).join(' ') });
      return;
    }
    const label = status === 'published' && saved?.status !== 'published' ? 'Publishing' : status === 'scheduled' ? 'Scheduling' : status === 'unpublished' ? 'Unpublishing' : status === 'draft' && saved?.status && saved.status !== 'draft' ? 'Moving to draft' : 'Saving';
    const post = await persist(target, label);
    if (!post) return;
    setShowErrors(false);
    const title = post.status === 'published' ? (label === 'Publishing' ? 'Published — the article is live on /blog.' : 'Saved. The live article now shows these changes.')
      : post.status === 'scheduled' ? `Scheduled for ${fmtDateTime(post.scheduledAt)} (${timezoneLabel()}).`
        : post.status === 'unpublished' ? 'Unpublished — removed from the public blog.' : 'Draft saved.';
    setNotice({ tone: 'success', title, body: post.isActive || post.status !== 'published' ? undefined : 'Note: this post is inactive, so it stays hidden publicly until you activate it.' });
  };

  /** Uploads attach to a saved post. A new post is created as a draft first. */
  const ensurePostId = async (): Promise<string | null> => {
    if (postId) return postId;
    const asDraft = { ...draft, status: 'draft' as const };
    const minimal = validateDraft(asDraft, { bannerConfirmed: false });
    if (minimal.title || minimal.slug || minimal.authorName) {
      setShowErrors(true);
      setTab('article');
      setNotice({ tone: 'error', title: 'Add a title, slug and author first.', body: 'Images are stored with a saved draft, so the post is created before the first upload.' });
      return null;
    }
    const post = await persist(asDraft, 'Creating draft so the image can be attached');
    if (post) setNotice({ tone: 'info', title: 'Draft created to hold your images.', body: draft.status !== 'draft' ? 'Your chosen status is not applied yet — use the publish controls when ready.' : undefined });
    return post?.id ?? null;
  };

  const uploadBanner = async (file: File) => {
    const m = await bannerUpload.upload(file, ensurePostId);
    if (m) { setMedia((list) => mergeMedia(list, [m])); set({ bannerMediaId: m.id }); }
  };
  const uploadSocial = async (file: File) => {
    const m = await socialUpload.upload(file, ensurePostId);
    if (m) { setMedia((list) => mergeMedia(list, [m])); set({ socialMediaId: m.id }); }
  };
  const uploadInline = async (file: File) => {
    const m = await inlineUpload.upload(file, ensurePostId);
    if (m) setMedia((list) => mergeMedia(list, [m]));
    return m;
  };

  const reloadLatest = async () => {
    if (!postId) return;
    if (dirty && !window.confirm('Discard your unsaved edits and load the latest saved version?')) return;
    const result = await detail.refetch();
    if (result.data) { applyServer(result.data); setConflict(false); setServerErrors({}); setNotice({ tone: 'info', title: 'Loaded the latest saved version.' }); }
    else setNotice({ tone: 'error', title: 'Could not reload the post.', details: safeErrorDetails(result.error) });
  };
  const keepMine = async () => {
    if (!postId) return;
    const result = await detail.refetch();
    if (!result.data) { setNotice({ tone: 'error', title: 'Could not read the newer version.', details: safeErrorDetails(result.error) }); return; }
    version.current = result.data.version;
    setMedia((m) => mergeMedia(m, [...(result.data!.media ?? []), result.data!.banner, result.data!.socialImage]));
    setConflict(false);
    setNotice({ tone: 'warning', title: `Your edits are kept. Saving now will replace version ${result.data.version} (updated ${fmtDateTime(result.data.updatedAt)}).` });
  };
  const discard = () => {
    if (!window.confirm('Discard all unsaved edits?')) return;
    if (postId && detail.data) applyServer(detail.data);
    else { const fresh = emptyDraft(defaultAuthor); setDraft(fresh); setBaseline(draftSignature(fresh)); setEditorKey((k) => k + 1); }
    setShowErrors(false); setServerErrors({}); setNotice({ tone: 'info', title: 'Unsaved edits discarded.' });
  };

  const doDelete = async () => {
    if (!postId) return;
    try {
      await remove.mutateAsync({ postId, data: { expectedVersion: version.current ?? 0 } });
      await Promise.all([client.invalidateQueries({ queryKey: getListAdminBlogPostsQueryKey() }), client.invalidateQueries({ queryKey: getGetAdminBlogAnalyticsQueryKey() })]);
      client.removeQueries({ queryKey: getGetAdminBlogPostQueryKey(postId) });
      setConfirmDelete(false);
      onDirtyRef.current(false);
      onDeleted();
    } catch (error) {
      setConfirmDelete(false);
      setNotice({ tone: 'error', title: errorStatus(error) === 409 ? 'Not deleted — the post changed since you loaded it. Reload, review, then delete.' : 'The post could not be deleted.', details: safeErrorDetails(error) });
    }
  };

  if (postId && !initialized) {
    if (detail.isError) return <div className="p-5"><Callout tone="error" title={errorStatus(detail.error) === 404 ? 'This post no longer exists.' : 'The post could not be loaded.'} details={safeErrorDetails(detail.error)} action={<><button type="button" className="blog-btn" onClick={() => void detail.refetch()}><RefreshCw className="h-3.5 w-3.5" />Retry</button><button type="button" className="blog-btn" onClick={onClose}>Back to list</button></>} /></div>;
    return <div role="status" aria-label="Loading post" className="grid gap-4 p-5 lg:grid-cols-[1fr_300px]"><div className="space-y-3"><div className="skeleton h-12 rounded-xl" /><div className="skeleton h-8 w-1/2 rounded-lg" /><div className="skeleton h-80 rounded-2xl" /></div><div className="skeleton h-96 rounded-2xl" /></div>;
  }

  const status = draft.status;
  const savedStatus = saved?.status ?? null;
  const isLive = savedStatus === 'published' && saved?.isActive;
  const requirements: [string, boolean][] = [
    ['Title, slug & author', Boolean(draft.title.trim() && draft.slug.trim() && draft.authorName.trim())],
    ['Excerpt', Boolean(draft.excerpt.trim())], ['Category', Boolean(draft.categoryId)], ['Banner image', Boolean(bannerMedia)], ['Article content', htmlHasContent(draft.contentHtml)],
  ];
  const busy = Boolean(saving) || bannerUpload.busy || inlineUpload.busy || socialUpload.busy;
  const scheduleIso = localInputToIso(draft.scheduledLocal);

  return <div className="grid gap-0 xl:grid-cols-[minmax(0,1fr)_320px]" data-testid="blog-post-editor">
    <div className="min-w-0 border-b border-border/70 xl:border-b-0 xl:border-r">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 px-4 py-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-2">
          <span className={`rounded-full px-2 py-1 font-mono text-[9px] font-semibold uppercase tracking-wider ${STATUS_STYLE[savedStatus ?? 'draft']}`} data-testid="status-post-saved">{postId ? STATUS_LABEL[savedStatus ?? 'draft'] : 'New · not saved'}</span>
          {dirty ? <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#6b5510]" data-testid="status-unsaved"><span className="blog-dirty-dot" />Unsaved changes</span>
            : postId && <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground" data-testid="status-all-saved"><Check className="h-3.5 w-3.5 text-primary" />All changes saved{saved ? ` · v${saved.version}` : ''}</span>}
        </div>
        <div className="flex items-center gap-1.5">
          {dirty && <button type="button" onClick={discard} className="blog-btn min-h-9 px-2.5" data-testid="button-discard-edits"><Undo2 className="h-3.5 w-3.5" />Discard</button>}
          {isLive && saved && <a href={`/blog/${encodeURIComponent(saved.slug)}`} target="_blank" rel="noopener noreferrer" className="blog-btn min-h-9 px-2.5" data-testid="link-view-public"><ExternalLink className="h-3.5 w-3.5" />View live</a>}
          <button type="button" onClick={onClose} aria-label="Close editor" className="blog-btn min-h-9 px-2.5" data-testid="button-close-editor"><X className="h-4 w-4" /></button>
        </div>
      </div>

      <nav aria-label="Editor sections" className="flex gap-1 overflow-x-auto border-b border-border/70 px-3 sm:px-5">
        {([['article', 'Article', FileText], ['banner', 'Banner', ImageIcon], ['seo', 'SEO & sharing', Search], ['preview', 'Preview', Eye]] as const).map(([key, name, Icon]) => {
          const flagged = key === 'banner' ? Boolean(errors.banner) : key === 'seo' ? Boolean(errors.canonicalUrl) : key === 'article' ? Boolean(errors.title || errors.slug || errors.content || errors.excerpt || errors.authorName) : false;
          return <button key={key} type="button" aria-pressed={tab === key} onClick={() => setTab(key)} className={`relative inline-flex min-h-11 shrink-0 items-center gap-1.5 px-3 text-xs font-bold transition-colors ${tab === key ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'}`} data-testid={`tab-editor-${key}`}>
            <Icon className="h-3.5 w-3.5" />{name}{flagged && <span className="h-1.5 w-1.5 rounded-full bg-destructive" aria-label="has errors" />}
            <span className={`absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-[#ced14e] transition-transform ${tab === key ? 'scale-x-100' : 'scale-x-0'}`} />
          </button>;
        })}
      </nav>

      {notice && <div className="px-4 pt-4 sm:px-6"><Callout tone={notice.tone} title={notice.title} details={notice.details} testId="status-editor-notice"
        action={conflict ? <><button type="button" className="blog-btn min-h-8 bg-white" onClick={() => void keepMine()} data-testid="button-conflict-keep">Keep my edits</button><button type="button" className="blog-btn min-h-8 bg-white" onClick={() => void reloadLatest()} data-testid="button-conflict-reload">Reload latest</button></> : notice.tone === 'success' || notice.tone === 'info' || notice.tone === 'warning' ? <button type="button" className="text-[11px] font-semibold underline" onClick={() => setNotice(null)}>Dismiss</button> : undefined}>{notice.body}</Callout></div>}

      <div className="p-4 sm:p-6">
        {tab === 'article' && <div className="space-y-5">
          <div>
            <label htmlFor="blog-title" className="sr-only">Title</label>
            <input id="blog-title" value={draft.title} maxLength={220} onChange={(e) => set({ title: e.target.value })} placeholder="Article title" aria-invalid={Boolean(errors.title)} aria-describedby="err-title" className="font-display w-full border-0 border-b-2 border-transparent bg-transparent pb-2 text-2xl font-bold tracking-tight outline-none transition-colors placeholder:text-muted-foreground/50 focus:border-[#ced14e] aria-[invalid=true]:border-destructive sm:text-3xl" data-testid="input-post-title" />
            <FieldError id="err-title" message={errors.title} />
            <div className="mt-2 flex flex-wrap items-center gap-1 font-mono text-[11px] text-muted-foreground">
              <span>/blog/</span>
              <input value={draft.slug} maxLength={180} onChange={(e) => set({ slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'), slugTouched: true })} onBlur={() => set({ slug: slugify(draft.slug) })} aria-label="URL slug" aria-invalid={Boolean(errors.slug)} aria-describedby="err-slug" className="min-w-[12rem] flex-1 rounded-md border border-dashed border-border bg-transparent px-2 py-1 text-foreground outline-none focus:border-primary aria-[invalid=true]:border-destructive" data-testid="input-post-slug" />
              {draft.slugTouched && draft.title && slugify(draft.title) !== draft.slug && <button type="button" onClick={() => set({ slug: slugify(draft.title), slugTouched: false })} className="rounded-md px-2 py-1 font-sans text-[10px] font-semibold text-primary hover:bg-secondary">Match title</button>}
            </div>
            <FieldError id="err-slug" message={errors.slug} />
            {savedStatus === 'published' && saved && draft.slug !== saved.slug && <p className="mt-1 text-[11px] text-[#6b5510]">Changing a published slug changes its public address; existing shared links to /blog/{saved.slug} will stop working.</p>}
          </div>
          <label className="block text-[11px] font-semibold text-muted-foreground"><span className="flex justify-between">Excerpt <span className="font-normal">shown on cards, search results and as the banner subtitle</span><span className="font-mono">{draft.excerpt.length}/500</span></span>
            <textarea value={draft.excerpt} maxLength={500} rows={2} onChange={(e) => set({ excerpt: e.target.value })} aria-invalid={Boolean(errors.excerpt)} className="blog-input mt-1" placeholder="One or two sentences that tell a cautious reader what they will learn." data-testid="input-post-excerpt" />
            <FieldError id="err-excerpt" message={errors.excerpt} />
          </label>
          <RichEditor key={editorKey} initialHtml={draft.contentHtml} onChange={(html) => set({ contentHtml: html })} onUploadImage={uploadInline} uploadState={inlineUpload.state} uploadBusy={inlineUpload.busy} error={errors.content} />
        </div>}

        {tab === 'banner' && <BannerPanel draft={draft} set={set} media={bannerMedia} onUpload={(f) => void uploadBanner(f)} uploadState={bannerUpload.state} busy={bannerUpload.busy} error={errors.banner} />}
        {tab === 'seo' && <SeoPanel draft={draft} set={set} errors={errors} media={media} onUpload={(f) => void uploadSocial(f)} uploadState={socialUpload.state} busy={socialUpload.busy} />}

        {tab === 'preview' && <div className="space-y-3">
          {!postId ? <Callout tone="info" title="Save the post to preview it.">Preview renders the saved version with the same template as the public blog. <button type="button" className="font-semibold underline" onClick={() => void save('draft')}>Save as draft now</button></Callout>
            : <>
              {dirty && <Callout tone="warning" title="Preview shows the last saved version — your unsaved edits are not included." testId="warning-preview-unsaved" action={<button type="button" className="blog-btn min-h-8 bg-white" disabled={busy} onClick={() => void save().then(() => void preview.refetch())} data-testid="button-save-and-preview"><Save className="h-3.5 w-3.5" />Save and refresh preview</button>}>Nothing is discarded; save to include them.</Callout>}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5">{([['desktop', Monitor], ['tablet', Tablet], ['mobile', Smartphone]] as const).map(([key, Icon]) => <button key={key} type="button" aria-pressed={device === key} aria-label={`${key} width`} onClick={() => setDevice(key)} className={`grid h-8 w-9 place-items-center rounded-md ${device === key ? 'bg-card shadow-sm' : 'text-muted-foreground'}`}><Icon className="h-4 w-4" /></button>)}</div>
                <button type="button" className="blog-btn min-h-9" onClick={() => void preview.refetch()} disabled={preview.isFetching} data-testid="button-refresh-preview"><RefreshCw className={`h-3.5 w-3.5 ${preview.isFetching ? 'animate-spin' : ''}`} />Refresh</button>
              </div>
              {preview.isLoading ? <div role="status" className="skeleton h-[70vh] rounded-2xl" />
                : preview.isError ? <Callout tone="error" title="Preview could not be generated." details={safeErrorDetails(preview.error)} action={<button type="button" className="blog-btn min-h-8 bg-white" onClick={() => void preview.refetch()}>Retry</button>} />
                  : preview.data && <div className="overflow-hidden rounded-2xl border border-border bg-[#e9efec] p-2 sm:p-3"><iframe title="Private article preview" srcDoc={preview.data.html} sandbox="allow-scripts" allowFullScreen className="mx-auto block h-[75vh] rounded-xl border border-border bg-white transition-[width] duration-300" style={{ width: device === 'desktop' ? '100%' : device === 'tablet' ? 'min(100%, 820px)' : 'min(100%, 390px)' }} data-testid="iframe-preview" /></div>}
            </>}
        </div>}
      </div>
    </div>

    <aside className="space-y-4 bg-[#f6f9f7] p-4 sm:p-5" aria-label="Publishing">
      <section className="rounded-2xl border border-card-border bg-card p-4">
        <p className="font-mono text-[9px] uppercase tracking-[.16em] text-primary">Publishing</p>
        <BannerPreview draft={draft} media={bannerMedia} compact />
        <ul className="mt-3 space-y-1.5" aria-label="Publishing requirements">
          {requirements.map(([name, ok]) => <li key={name} className={`flex items-center gap-2 text-[11px] ${ok ? 'text-foreground' : 'text-muted-foreground'}`}><span className={`grid h-4 w-4 place-items-center rounded-full ${ok ? 'bg-primary text-primary-foreground' : 'border border-border'}`}>{ok && <Check className="h-3 w-3" />}</span>{name}</li>)}
        </ul>
        <p className="mt-2 text-[10px] text-muted-foreground">Drafts can be saved incomplete. Publishing and scheduling need every item.</p>

        <div className="mt-4 grid gap-2">
          <button type="button" disabled={busy} onClick={() => void save()} className="blog-btn-primary w-full" data-testid="button-save-post">{saving ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}{saving ? `${saving}…` : !postId ? `Save as ${STATUS_LABEL[status].toLowerCase()}` : `Save · ${STATUS_LABEL[status]}`}</button>
          {savedStatus !== 'published' && <button type="button" disabled={busy} onClick={() => void save('published')} className="blog-btn blog-btn-signal w-full" data-testid="button-publish-now"><Rocket className="h-4 w-4" />Publish now</button>}
          {(savedStatus === 'published' || savedStatus === 'scheduled') && <button type="button" disabled={busy} onClick={() => void save('unpublished')} className="blog-btn w-full" data-testid="button-unpublish">Unpublish</button>}
          {postId && savedStatus !== 'draft' && <button type="button" disabled={busy} onClick={() => void save('draft')} className="blog-btn w-full" data-testid="button-move-draft">Move to draft</button>}
          {!postId && status !== 'draft' && <button type="button" disabled={busy} onClick={() => void save('draft')} className="blog-btn w-full" data-testid="button-save-draft">Save as draft instead</button>}
        </div>

        <div className="mt-4 rounded-xl border border-dashed border-border p-3">
          <label className="block text-[11px] font-semibold text-muted-foreground"><span className="flex items-center gap-1.5"><CalendarClock className="h-3.5 w-3.5" />Schedule publication</span>
            <input type="datetime-local" value={draft.scheduledLocal} onChange={(e) => set({ scheduledLocal: e.target.value })} aria-invalid={Boolean(errors.scheduledAt)} aria-describedby="schedule-tz" className="blog-input mt-1" data-testid="input-schedule-at" />
          </label>
          <p id="schedule-tz" className="mt-1 text-[10px] text-muted-foreground">Your timezone: <span className="font-mono">{timezoneLabel()}</span>{scheduleIso && <> · stored as <span className="font-mono">{scheduleIso.replace('.000Z', 'Z')}</span></>}</p>
          <FieldError id="err-schedule" message={errors.scheduledAt} />
          <button type="button" disabled={busy || !draft.scheduledLocal} onClick={() => void save('scheduled')} className="blog-btn mt-2 w-full" data-testid="button-schedule">{savedStatus === 'scheduled' ? 'Update schedule' : 'Schedule'}</button>
        </div>
        {saved && <dl className="mt-3 grid grid-cols-2 gap-1 text-[10px]"><dt className="text-muted-foreground">Published</dt><dd className="text-right">{fmtDateTime(saved.publishedAt)}</dd><dt className="text-muted-foreground">Last saved</dt><dd className="text-right">{fmtDateTime(saved.updatedAt)}</dd><dt className="text-muted-foreground">Recorded views</dt><dd className="text-right font-mono">{saved.views.toLocaleString()}</dd></dl>}
      </section>

      <section className="space-y-3 rounded-2xl border border-card-border bg-card p-4">
        <p className="font-mono text-[9px] uppercase tracking-[.16em] text-primary">Organisation</p>
        <label className="block text-[11px] font-semibold text-muted-foreground">Author<input value={draft.authorName} maxLength={120} onChange={(e) => set({ authorName: e.target.value })} aria-invalid={Boolean(errors.authorName)} className="blog-input mt-1" data-testid="input-post-author" /><FieldError id="err-author" message={errors.authorName} /></label>
        <label className="block text-[11px] font-semibold text-muted-foreground"><span className="flex justify-between">Category<button type="button" onClick={onManageCategories} className="font-semibold text-primary hover:underline">Manage</button></span>
          <select value={draft.categoryId} onChange={(e) => set({ categoryId: e.target.value })} aria-invalid={Boolean(errors.categoryId)} className="blog-input mt-1" data-testid="select-post-category"><option value="">No category</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          {!categories.length && <span className="mt-1 block text-[10px] font-normal">No categories yet — create one under Categories.</span>}
          <FieldError id="err-category" message={errors.categoryId} />
        </label>
        <div>
          <label htmlFor="blog-tags" className="text-[11px] font-semibold text-muted-foreground">Tags <span className="font-normal">({draft.tags.length}/20, Enter or comma to add)</span></label>
          <div className="mt-1 flex flex-wrap gap-1.5 rounded-xl border border-input bg-background p-1.5 focus-within:border-primary">
            {draft.tags.map((t) => <span key={t} className="inline-flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 font-mono text-[10px]">#{t}<button type="button" aria-label={`Remove tag ${t}`} onClick={() => set({ tags: draft.tags.filter((x) => x !== t) })} className="rounded-full hover:text-destructive"><X className="h-3 w-3" /></button></span>)}
            <input id="blog-tags" value={tagInput} onChange={(e) => { const v = e.target.value; if (v.includes(',')) { set({ tags: parseTags(v, draft.tags) }); setTagInput(''); } else setTagInput(v); }}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (tagInput.trim()) { set({ tags: parseTags(tagInput, draft.tags) }); setTagInput(''); } } else if (e.key === 'Backspace' && !tagInput && draft.tags.length) set({ tags: draft.tags.slice(0, -1) }); }}
              onBlur={() => { if (tagInput.trim()) { set({ tags: parseTags(tagInput, draft.tags) }); setTagInput(''); } }}
              disabled={draft.tags.length >= 20} maxLength={50} className="min-w-[6rem] flex-1 bg-transparent px-1 py-1 text-xs outline-none" placeholder={draft.tags.length ? '' : 'testnet, safety'} data-testid="input-post-tags" />
          </div>
        </div>
        <label className="block text-[11px] font-semibold text-muted-foreground">Display order <span className="font-normal">(lower appears first in “Editor’s order”)</span><input type="number" inputMode="numeric" min={0} max={1000000} step={1} value={draft.displayOrder} onChange={(e) => set({ displayOrder: e.target.value })} aria-invalid={Boolean(errors.displayOrder)} className="blog-input mt-1 font-mono" data-testid="input-post-order" /><FieldError id="err-order" message={errors.displayOrder} /></label>
        <div className="divide-y divide-border/70">
          <Switch checked={draft.isFeatured} onChange={(v) => set({ isFeatured: v })} label="Featured" hint="Eligible for the Featured section at the top of /blog" testId="switch-post-featured" />
          <Switch checked={draft.isActive} onChange={(v) => set({ isActive: v })} label="Active" hint="Inactive posts stay hidden even when published" testId="switch-post-active" />
        </div>
      </section>

      {postId && <button type="button" onClick={() => setConfirmDelete(true)} disabled={busy || remove.isPending} className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-destructive/30 px-3 py-2.5 text-xs font-semibold text-destructive transition hover:bg-destructive/5 disabled:opacity-50" data-testid="button-delete-post"><Trash2 className="h-4 w-4" />Delete post</button>}
    </aside>

    <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete “{draft.title || 'this post'}”?</AlertDialogTitle>
          <AlertDialogDescription>The post is removed from the public blog and this list immediately. Its publication history stays in the audit log. Uploaded images are no longer referenced by the article.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel data-testid="button-cancel-delete">Keep post</AlertDialogCancel>
          <AlertDialogAction onClick={(e) => { e.preventDefault(); void doDelete(); }} className="bg-destructive text-destructive-foreground hover:bg-destructive/90" data-testid="button-confirm-delete">{remove.isPending ? 'Deleting…' : 'Delete post'}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>;
}

function mergeMedia(list: BlogMedia[], extra: (BlogMedia | null | undefined)[]): BlogMedia[] {
  const map = new Map(list.map((m) => [m.id, m]));
  for (const m of extra) if (m) map.set(m.id, m);
  return [...map.values()];
}
