import { useDeferredValue, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Eye, FilePlus2, LoaderCircle, Newspaper, Search, Star } from 'lucide-react';
import {
  getAdminBlogPost, getGetAdminBlogAnalyticsQueryKey, getGetAdminBlogPostQueryKey, getListAdminBlogPostsQueryKey, useListAdminBlogPosts, useUpdateAdminBlogPost,
} from '@workspace/api-client-react';
import type { BlogCategory, BlogPost, ListAdminBlogPostsParams, ListAdminBlogPostsStatus } from '@workspace/api-client-react';
import { STATUS_LABEL, draftFromPost, draftToInput, fmtDateTime, fmtNumber, safeErrorDetails } from './blog-utils';
import { Callout } from './feedback';
import { STATUS_STYLE } from './post-editor';

interface QuickPatch { isActive?: boolean; isFeatured?: boolean; displayOrder?: number }

export default function PostList({ categories, selectedId, lockedId, onSelect, onNew }: {
  categories: BlogCategory[]; selectedId: string | null; lockedId: string | null; onSelect: (id: string) => void; onNew: () => void;
}) {
  const client = useQueryClient();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<ListAdminBlogPostsStatus | ''>('');
  const [category, setCategory] = useState('');
  const [page, setPage] = useState(1);
  const deferred = useDeferredValue(search.trim());
  const params = useMemo<ListAdminBlogPostsParams>(() => ({ search: deferred || undefined, status: status || undefined, category: category || undefined, page }), [deferred, status, category, page]);
  const list = useListAdminBlogPosts(params, { query: { queryKey: getListAdminBlogPostsQueryKey(params), placeholderData: (prev) => prev } });
  const update = useUpdateAdminBlogPost({ mutation: { meta: { suppressGlobalError: true } } });
  const updateRef = useRef(update.mutateAsync);
  updateRef.current = update.mutateAsync;
  const [pending, setPending] = useState<string | null>(null);
  const [orderDrafts, setOrderDrafts] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; title: string; details?: string } | null>(null);

  /** Quick edits read the full latest record (incl. content + version) so nothing else is overwritten. */
  const quick = async (post: BlogPost, patch: QuickPatch, label: string) => {
    setPending(post.id);
    setFeedback(null);
    try {
      const latest = await client.fetchQuery({ queryKey: getGetAdminBlogPostQueryKey(post.id), queryFn: () => getAdminBlogPost(post.id), staleTime: 0 });
      const input = { ...draftToInput(draftFromPost(latest), latest.version), ...patch };
      const saved = await updateRef.current({ postId: post.id, data: input });
      client.setQueryData(getGetAdminBlogPostQueryKey(post.id), saved);
      await Promise.all([client.invalidateQueries({ queryKey: getListAdminBlogPostsQueryKey() }), client.invalidateQueries({ queryKey: getGetAdminBlogAnalyticsQueryKey() })]);
      setFeedback({ tone: 'success', title: `${label} — “${saved.title}”.` });
      return true;
    } catch (error) {
      setFeedback({ tone: 'error', title: `${label} failed for “${post.title}”. Nothing else was changed.`, details: safeErrorDetails(error) });
      return false;
    } finally {
      setPending(null);
    }
  };

  const items = list.data?.items ?? [];
  const totalPages = list.data ? Math.max(1, Math.ceil(list.data.total / Math.max(1, list.data.pageSize))) : 1;
  const commitOrder = (post: BlogPost) => {
    const raw = orderDrafts[post.id];
    if (raw === undefined) return;
    const n = Number(raw);
    if (!raw.trim() || !Number.isInteger(n) || n < 0 || n > 1_000_000) {
      setFeedback({ tone: 'error', title: 'Display order must be a whole number between 0 and 1,000,000.' });
      return;
    }
    setOrderDrafts(({ [post.id]: _, ...rest }) => rest);
    if (n === post.displayOrder) return;
    void quick(post, { displayOrder: n }, `Display order set to ${n}`);
  };
  const filtered = Boolean(deferred || status || category);

  return <div className="flex h-full min-h-0 flex-col" data-testid="blog-post-list">
    <div className="space-y-2 border-b border-border/70 p-4">
      <div className="flex items-center justify-between gap-2">
        <div><p className="font-mono text-[9px] uppercase tracking-[.16em] text-primary">Articles</p><p className="font-display text-lg font-bold" data-testid="text-post-total">{list.data ? `${fmtNumber(list.data.total)} post${list.data.total === 1 ? '' : 's'}` : 'Posts'}</p></div>
        <button type="button" onClick={onNew} className="blog-btn-primary" data-testid="button-new-post"><FilePlus2 className="h-4 w-4" />New post</button>
      </div>
      <label className="relative block"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><input type="search" value={search} maxLength={120} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Search title, slug, author" aria-label="Search posts" className="blog-input pl-9" data-testid="input-search-posts" /></label>
      <div className="grid grid-cols-2 gap-2">
        <select value={status} onChange={(e) => { setStatus(e.target.value as typeof status); setPage(1); }} aria-label="Filter by status" className="blog-input" data-testid="select-filter-status"><option value="">All statuses</option>{(Object.keys(STATUS_LABEL) as ListAdminBlogPostsStatus[]).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select>
        <select value={category} onChange={(e) => { setCategory(e.target.value); setPage(1); }} aria-label="Filter by category" className="blog-input" data-testid="select-filter-category"><option value="">All categories</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
      </div>
      <p className="text-[10px] text-muted-foreground">Set sequence numbers to arrange posts. Lower numbers appear first within each featured group.</p>
    </div>

    {feedback && <div className="px-4 pt-3"><Callout tone={feedback.tone} title={feedback.title} details={feedback.details} testId="status-list-feedback" /></div>}

    <div className="min-h-0 flex-1 overflow-y-auto">
      {list.isLoading ? <div role="status" aria-label="Loading posts" className="space-y-2 p-4">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-20 rounded-xl" />)}</div>
        : list.isError ? <div className="p-4"><Callout tone="error" title="Posts could not load." details={safeErrorDetails(list.error)} action={<button type="button" className="blog-btn min-h-8 bg-white" onClick={() => void list.refetch()}>Retry</button>} /></div>
          : !items.length ? <div className="grid justify-items-center px-6 py-14 text-center" data-testid="empty-posts">
            <span className="grid h-14 w-14 place-items-center rounded-2xl bg-primary/10 text-primary"><Newspaper className="h-6 w-6" /></span>
            <p className="font-display mt-4 text-lg font-bold">{filtered ? 'No posts match' : 'No articles yet'}</p>
            <p className="mt-1 max-w-xs text-xs leading-5 text-muted-foreground">{filtered ? 'Try a different keyword, status or category.' : 'Write the first guide. Drafts stay private until you publish or schedule them.'}</p>
            {filtered ? <button type="button" className="blog-btn mt-4" onClick={() => { setSearch(''); setStatus(''); setCategory(''); }}>Clear filters</button> : <button type="button" className="blog-btn-primary mt-4" onClick={onNew}><FilePlus2 className="h-4 w-4" />Write first article</button>}
          </div>
            : <ol className={`divide-y divide-border/70 ${list.isFetching ? 'opacity-70 transition-opacity' : ''}`}>
              {items.map((post) => {
                const locked = lockedId === post.id;
                const busy = pending === post.id;
                return <li key={post.id} className="blog-row group" data-selected={selectedId === post.id} data-testid={`row-post-${post.id}`}>
                  <div className="flex gap-3 p-3 sm:px-4">
                    <button type="button" onClick={() => onSelect(post.id)} className="flex min-w-0 flex-1 gap-3 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid={`button-open-post-${post.id}`}>
                      <span className="relative h-14 w-24 shrink-0 overflow-hidden rounded-lg bg-gradient-to-br from-[#17302f] to-[#2c5f59]">{post.banner && <img src={post.banner.url} alt="" loading="lazy" className="h-full w-full object-cover" />}{post.isFeatured && <Star className="absolute left-1 top-1 h-3.5 w-3.5 fill-[#ced14e] text-[#ced14e]" aria-label="Featured" />}</span>
                      <span className="min-w-0 flex-1">
                        <span className="line-clamp-2 text-[13px] font-semibold leading-snug">{post.title || 'Untitled'}</span>
                        <span className="mt-1 flex flex-wrap items-center gap-1.5">
                          <span className={`rounded-full px-1.5 py-0.5 font-mono text-[8.5px] font-semibold uppercase ${STATUS_STYLE[post.status]}`}>{STATUS_LABEL[post.status]}</span>
                          {!post.isActive && <span className="rounded-full border border-border px-1.5 py-0.5 font-mono text-[8.5px] uppercase text-muted-foreground">Inactive</span>}
                          {post.category && <span className="truncate text-[10px] text-muted-foreground">{post.category.name}</span>}
                        </span>
                        <span className="mt-1 flex flex-wrap gap-x-2 font-mono text-[9.5px] text-muted-foreground"><span className="inline-flex items-center gap-0.5"><Eye className="h-3 w-3" />{fmtNumber(post.views)}</span><span>{post.status === 'scheduled' ? `Due ${fmtDateTime(post.scheduledAt)}` : `Upd. ${fmtDateTime(post.updatedAt)}`}</span></span>
                      </span>
                    </button>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      {busy ? <LoaderCircle className="m-2 h-4 w-4 animate-spin text-primary" aria-label="Updating" /> : <>
                        <input type="number" min={0} max={1000000} aria-label={`Display order for ${post.title}`} disabled={locked || Boolean(pending)} value={orderDrafts[post.id] ?? String(post.displayOrder)} onChange={(e) => setOrderDrafts((d) => ({ ...d, [post.id]: e.target.value }))} onBlur={() => commitOrder(post)} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} className="h-7 w-16 rounded-md border border-border bg-background px-1.5 text-right font-mono text-[11px] disabled:opacity-40" data-testid={`input-order-${post.id}`} />
                        <div className="flex gap-0.5">
                          <button type="button" disabled={locked || Boolean(pending)} aria-pressed={post.isFeatured} onClick={() => void quick(post, { isFeatured: !post.isFeatured }, post.isFeatured ? 'Removed from featured' : 'Marked featured')} title={post.isFeatured ? 'Unfeature' : 'Feature'} className={`grid h-7 w-7 place-items-center rounded-md border disabled:opacity-25 ${post.isFeatured ? 'border-[#ced14e] bg-[#ced14e]/30' : 'border-border hover:bg-secondary'}`} data-testid={`button-feature-${post.id}`}><Star className="h-3.5 w-3.5" /></button>
                          <button type="button" disabled={locked || Boolean(pending)} aria-pressed={post.isActive} onClick={() => void quick(post, { isActive: !post.isActive }, post.isActive ? 'Deactivated' : 'Activated')} className={`h-7 rounded-md border px-1.5 text-[9.5px] font-bold disabled:opacity-25 ${post.isActive ? 'border-primary/40 text-primary' : 'border-border text-muted-foreground'}`} data-testid={`button-active-${post.id}`}>{post.isActive ? 'On' : 'Off'}</button>
                        </div>
                      </>}
                    </div>
                  </div>
                </li>;
              })}
            </ol>}
    </div>
    {list.data && totalPages > 1 && <div className="flex items-center justify-between border-t border-border/70 px-4 py-2.5">
      <span className="font-mono text-[10px] text-muted-foreground">Page {list.data.page} / {totalPages}</span>
      <div className="flex gap-1.5"><button type="button" className="blog-btn min-h-8 px-2.5" disabled={page <= 1 || list.isFetching} onClick={() => setPage((p) => Math.max(1, p - 1))}>Previous</button><button type="button" className="blog-btn min-h-8 px-2.5" disabled={page >= totalPages || list.isFetching} onClick={() => setPage((p) => p + 1)}>Next</button></div>
    </div>}
  </div>;
}
