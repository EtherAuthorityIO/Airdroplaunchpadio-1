import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getListAdminRunningNewsQueryKey,
  getListPublicRunningNewsQueryKey,
  useCreateAdminRunningNewsItem,
  useDeleteAdminRunningNewsItem,
  useListAdminRunningNews,
  useUpdateAdminRunningNewsItem,
  useUpdateAdminRunningNewsOrder,
} from '@workspace/api-client-react';
import type { RunningNewsItem } from '@workspace/api-client-react';
import { ArrowDown, ArrowUp, Check, Copy, LoaderCircle, Megaphone, Pencil, Plus, Trash2, X } from 'lucide-react';
import QueryErrorNotice from '@/components/query-error-notice';
import { safeErrorDetails } from '@/lib/error-feedback';
import { AdminFieldError, AdminGuidance } from '@/components/admin-guidance';

const card = 'rounded-2xl border border-card-border bg-card shadow-sm';
const control = 'w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring';

export default function AdminRunningNewsPanel() {
  const client = useQueryClient();
  const news = useListAdminRunningNews({
    query: { queryKey: getListAdminRunningNewsQueryKey(), refetchInterval: 15000 },
  });
  const create = useCreateAdminRunningNewsItem();
  const update = useUpdateAdminRunningNewsItem();
  const remove = useDeleteAdminRunningNewsItem();
  const orderSave = useUpdateAdminRunningNewsOrder();
  const [editing, setEditing] = useState<RunningNewsItem | null>(null);
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [active, setActive] = useState(true);
  const [orderDraft, setOrderDraft] = useState<string[] | null>(null);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{ title?: string; url?: string }>({});
  const pending = create.isPending || update.isPending;
  const serverItems = news.data?.items ?? [];
  const draftIds = orderDraft ?? serverItems.map((item) => item.id);
  const orderedItems = [
    ...draftIds.map((id) => serverItems.find((item) => item.id === id)).filter((item): item is RunningNewsItem => !!item),
    ...serverItems.filter((item) => !draftIds.includes(item.id)),
  ];

  const refresh = async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: getListAdminRunningNewsQueryKey() }),
      client.invalidateQueries({ queryKey: getListPublicRunningNewsQueryKey() }),
    ]);
  };
  const resetForm = () => {
    setEditing(null);
    setTitle('');
    setUrl('');
    setActive(true);
  };
  const editItem = (item: RunningNewsItem) => {
    setEditing(item);
    setTitle(item.title);
    setUrl(item.url ?? '');
    setActive(item.isActive);
    setFeedback('');
    setError('');
  };
  const save = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFeedback('');
    setError('');
    const cleanTitle = title.trim();
    const cleanUrl = url.trim();
    if (!cleanTitle) {
      setFieldErrors((current) => ({ ...current, title: 'Enter a headline before saving.' }));
      setFeedback('Enter a headline before saving.');
      return;
    }
    if (cleanUrl) {
      try {
        const parsed = new URL(cleanUrl);
        if (parsed.protocol !== 'https:' || parsed.username || parsed.password) throw new Error('Unsupported URL');
      } catch {
        setFieldErrors((current) => ({ ...current, url: 'Enter a valid HTTPS destination without embedded credentials, or leave it empty.' }));
        setFeedback('Enter a valid HTTPS link without embedded credentials, or leave the link field empty.');
        return;
      }
    }
    const data = { title: cleanTitle, url: cleanUrl || null, isActive: active };
    const done = async (message: string) => {
      await refresh();
      if (!editing) setOrderDraft(null);
      resetForm();
      setFeedback(message);
    };
    if (editing) {
      update.mutate({ newsId: editing.id, data }, {
        onSuccess: () => { void done('Running news item updated and user-facing news refreshed.'); },
        onError: (reason) => { setFeedback('The item could not be updated. Your edits remain available.'); setError(safeErrorDetails(reason)); },
      });
    } else {
      create.mutate({ data }, {
        onSuccess: () => { void done('Running news item added and user-facing news refreshed.'); },
        onError: (reason) => { setFeedback('The item could not be added. Your text remains available.'); setError(safeErrorDetails(reason)); },
      });
    }
  };
  const toggleActive = (item: RunningNewsItem) => {
    setFeedback('');
    setError('');
    update.mutate({ newsId: item.id, data: { title: item.title, url: item.url, isActive: !item.isActive } }, {
      onSuccess: async () => { await refresh(); setFeedback(`“${item.title}” is now ${item.isActive ? 'inactive' : 'active'}.`); },
      onError: (reason) => { setFeedback('The active state could not be changed.'); setError(safeErrorDetails(reason)); },
    });
  };
  const deleteItem = (item: RunningNewsItem) => {
    if (!window.confirm(`Delete “${item.title}” from the running news bar?`)) return;
    setFeedback('');
    setError('');
    remove.mutate({ newsId: item.id }, {
      onSuccess: async () => {
        await refresh();
        if (editing?.id === item.id) resetForm();
        setOrderDraft(null);
        setFeedback('Running news item deleted and user-facing news refreshed.');
      },
      onError: (reason) => { setFeedback('The item could not be deleted.'); setError(safeErrorDetails(reason)); },
    });
  };
  const moveItem = (index: number, direction: -1 | 1) => {
    const next = [...orderedItems];
    const destination = index + direction;
    if (destination < 0 || destination >= next.length) return;
    [next[index], next[destination]] = [next[destination], next[index]];
    setOrderDraft(next.map((item) => item.id));
    setFeedback('');
  };
  const saveOrder = () => {
    if (!orderDraft) return;
    setFeedback('');
    setError('');
    orderSave.mutate({ data: { orderedNewsIds: orderedItems.map((item) => item.id) } }, {
      onSuccess: async () => { await refresh(); setOrderDraft(null); setFeedback('Full running news order saved and published.'); },
      onError: (reason) => { setFeedback('The order could not be saved. Your reordered list remains available.'); setError(safeErrorDetails(reason)); },
    });
  };
  const copyError = async () => {
    try {
      await navigator.clipboard.writeText(error);
      setFeedback('Error details copied.');
    } catch {
      setError(`${error}\nClipboard access failed. Select and copy these details manually.`);
    }
  };

  return <section className={`${card} overflow-hidden`} data-testid="section-admin-running-news">
    <header className="flex flex-wrap items-start justify-between gap-4 border-b border-border/70 p-5 sm:p-6">
      <div className="flex items-start gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-primary/10 text-primary"><Megaphone className="h-5 w-5" aria-hidden="true" /></span><div><p className="font-mono text-[9px] uppercase tracking-[.15em] text-primary">User Panel announcement strip</p><h2 className="font-display mt-1 text-xl font-bold">Running News Bar</h2><p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">Manage the headlines shown under the User Panel header. Only active items are published; changes refresh the public ticker automatically.</p></div></div>
      {news.data && <span className="rounded-full bg-muted px-3 py-1.5 font-mono text-[10px]" data-testid="text-running-news-count">{news.data.items.length} {news.data.items.length === 1 ? 'item' : 'items'} · {news.data.items.filter((item) => item.isActive).length} active</span>}
    </header>
     <div className="px-5 pt-4 sm:px-6">
       <AdminGuidance
         purpose="Publish concise headlines below the User Panel header and optionally link each headline to its destination."
         scope="Only active items appear in the public running-news ticker; order applies to the full list, including inactive headlines."
         confirm="Save an item, use its active control to publish or hide it, and use Save full order after reordering."
       />
     </div>
     <form onSubmit={save} className="space-y-3 border-b border-border/70 p-5 sm:p-6" data-testid="form-running-news">
      <div className="flex items-center justify-between gap-3"><h3 className="text-sm font-bold">{editing ? 'Edit headline' : 'Add a headline'}</h3>{editing && <button type="button" onClick={resetForm} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-semibold hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid="button-cancel-running-news-edit"><X className="h-3.5 w-3.5" />Cancel</button>}</div>
      <label className="block text-xs font-semibold text-muted-foreground">Headline
         <input required minLength={1} maxLength={180} value={title} onInvalid={() => setFieldErrors((current) => ({ ...current, title: 'Enter a headline before saving.' }))} onChange={(event) => { setTitle(event.target.value); setFieldErrors((current) => ({ ...current, title: undefined })); }} aria-invalid={!!fieldErrors.title} aria-describedby={fieldErrors.title ? 'running-news-title-error' : undefined} className={`${control} mt-1.5`} placeholder="A short update for users" data-testid="input-running-news-title" />
         {fieldErrors.title && <AdminFieldError id="running-news-title-error">{fieldErrors.title}</AdminFieldError>}
      </label>
      <label className="block text-xs font-semibold text-muted-foreground">Destination link <span className="font-normal">(optional)</span>
         <input type="url" value={url} onInvalid={() => setFieldErrors((current) => ({ ...current, url: 'Enter a valid URL, or leave the optional destination empty.' }))} onChange={(event) => { setUrl(event.target.value); setFieldErrors((current) => ({ ...current, url: undefined })); }} aria-invalid={!!fieldErrors.url} aria-describedby={fieldErrors.url ? 'running-news-url-error' : undefined} className={`${control} mt-1.5`} placeholder="https://example.org/campaign" data-testid="input-running-news-url" />
         {fieldErrors.url && <AdminFieldError id="running-news-url-error">{fieldErrors.url}</AdminFieldError>}
      </label>
      <label className="flex min-h-10 items-center gap-2 text-xs font-semibold text-foreground"><input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} className="h-4 w-4 accent-primary" data-testid="checkbox-running-news-active" />Show this item to users</label>
       <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-[10px] text-muted-foreground">{title.length}/180 headline characters · {url ? 'HTTPS links open in a new tab' : 'No link; headline stays non-clickable'}</p><button type="submit" disabled={pending} aria-busy={pending} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 text-xs font-bold text-primary-foreground disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid="button-save-running-news">{pending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : editing ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}{pending ? 'Saving…' : editing ? 'Save changes' : 'Add headline'}</button></div>
    </form>
    {feedback && <div role={error ? 'alert' : 'status'} className={`flex flex-wrap items-center gap-2 border-b border-border/70 px-5 py-3 text-xs ${error ? 'bg-amber-50 text-amber-950' : 'bg-primary/[.04] text-primary'}`} data-testid="status-running-news-feedback"><span>{feedback}</span>{error && <><code className="w-full break-words font-mono text-[10px]" data-testid="text-running-news-error-details">{error}</code><button type="button" onClick={() => void copyError()} className="inline-flex min-h-8 items-center gap-1 rounded-md border border-current/20 px-2 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid="button-copy-running-news-error"><Copy className="h-3 w-3" />Copy details</button></>}</div>}
    {news.isLoading ? <div role="status" className="space-y-3 p-5" data-testid="status-running-news-admin-loading"><div className="skeleton h-16 rounded-xl" /><div className="skeleton h-16 rounded-xl" /></div>
      : news.isError ? <div className="p-5"><QueryErrorNotice title="Running news items could not load." error={news.error} onRetry={() => news.refetch()} /></div>
        : !orderedItems.length ? <div className="grid justify-items-center px-6 py-10 text-center" data-testid="empty-running-news-admin"><Megaphone className="h-7 w-7 text-muted-foreground/50" aria-hidden="true" /><p className="mt-3 text-sm font-semibold">No running news items yet</p><p className="mt-1 text-xs text-muted-foreground">Add a headline above. The welcome message remains visible to users until an active item is published.</p></div>
          : <><ol className="divide-y divide-border/70">{orderedItems.map((item, index) => <li key={item.id} className="grid gap-3 p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:p-5" data-testid={`admin-running-news-item-${item.id}`}>
            <div className="flex min-w-0 items-start gap-3"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-muted font-mono text-xs" aria-label={`Position ${index + 1}`}>{index + 1}</span><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h3 className="break-words text-sm font-bold">{item.title}</h3><span className={`rounded-full px-2 py-1 font-mono text-[9px] uppercase ${item.isActive ? 'bg-emerald-50 text-emerald-800' : 'bg-muted text-muted-foreground'}`} data-testid={`status-running-news-active-${item.id}`}>{item.isActive ? 'Active' : 'Inactive'}</span></div><p className="mt-1 break-all text-[11px] text-muted-foreground">{item.url ?? 'No destination link'}</p><p className="mt-1 font-mono text-[9px] text-muted-foreground">Updated {new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(item.updatedAt))}</p></div></div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => moveItem(index, -1)} disabled={index === 0 || orderSave.isPending} aria-label={`Move ${item.title} up`} className="grid h-9 w-9 place-items-center rounded-lg border border-border hover:bg-secondary disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid={`button-running-news-up-${item.id}`}><ArrowUp className="h-4 w-4" /></button>
              <button type="button" onClick={() => moveItem(index, 1)} disabled={index === orderedItems.length - 1 || orderSave.isPending} aria-label={`Move ${item.title} down`} className="grid h-9 w-9 place-items-center rounded-lg border border-border hover:bg-secondary disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid={`button-running-news-down-${item.id}`}><ArrowDown className="h-4 w-4" /></button>
              <button type="button" onClick={() => editItem(item)} disabled={pending || update.isPending || remove.isPending} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-semibold hover:bg-secondary disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid={`button-edit-running-news-${item.id}`}><Pencil className="h-3.5 w-3.5" />Edit</button>
              <button type="button" onClick={() => toggleActive(item)} disabled={update.isPending || remove.isPending} className={`inline-flex min-h-9 items-center rounded-lg px-3 text-xs font-semibold disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${item.isActive ? 'border border-border hover:bg-secondary' : 'bg-primary text-primary-foreground hover:bg-primary/90'}`} data-testid={`button-toggle-running-news-${item.id}`}>{item.isActive ? 'Deactivate' : 'Activate'}</button>
              <button type="button" onClick={() => deleteItem(item)} disabled={remove.isPending || update.isPending} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-rose-200 px-3 text-xs font-semibold text-rose-800 hover:bg-rose-50 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid={`button-delete-running-news-${item.id}`}>{remove.isPending ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}{remove.isPending ? 'Deleting…' : 'Delete'}</button>
            </div>
          </li>)}</ol><div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 p-4 sm:px-5"><p className="text-[10px] text-muted-foreground">Save order submits the complete list of item IDs, including inactive headlines.</p><button type="button" onClick={saveOrder} disabled={!orderDraft || orderSave.isPending} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 text-xs font-bold text-primary-foreground disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid="button-save-running-news-order"><Check className="h-4 w-4" />{orderSave.isPending ? 'Saving order…' : 'Save full order'}</button></div></>}
  </section>;
}
