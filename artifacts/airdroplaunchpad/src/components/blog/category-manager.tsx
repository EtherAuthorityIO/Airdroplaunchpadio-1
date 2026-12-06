import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Check, FolderPlus, Pencil, Tags, Trash2, X } from 'lucide-react';
import {
  getListAdminBlogCategoriesQueryKey, getListAdminBlogPostsQueryKey, getListPublicBlogCategoriesQueryKey,
  useCreateAdminBlogCategory, useDeleteAdminBlogCategory, useUpdateAdminBlogCategory,
} from '@workspace/api-client-react';
import type { BlogCategory } from '@workspace/api-client-react';
import { SLUG_PATTERN, errorStatus, safeErrorDetails, slugify } from './blog-utils';
import { Callout, type Tone } from './feedback';

function validate(name: string, slug: string): string {
  if (!name.trim()) return 'Add a category name.';
  if (name.trim().length > 80) return 'Names are limited to 80 characters.';
  if (!SLUG_PATTERN.test(slug)) return 'Slug must use lowercase letters, numbers and single hyphens.';
  return '';
}

export default function CategoryManager({ categories, loading, error, onRetry }: { categories: BlogCategory[]; loading: boolean; error: unknown; onRetry: () => void }) {
  const client = useQueryClient();
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [editing, setEditing] = useState<{ id: string; name: string; slug: string } | null>(null);
  const [notice, setNotice] = useState<{ tone: Tone; title: string; body?: string; details?: string } | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const opts = { mutation: { meta: { suppressGlobalError: true } } };
  const create = useCreateAdminBlogCategory(opts);
  const update = useUpdateAdminBlogCategory(opts);
  const remove = useDeleteAdminBlogCategory(opts);

  const refresh = () => Promise.all([
    client.invalidateQueries({ queryKey: getListAdminBlogCategoriesQueryKey() }),
    client.invalidateQueries({ queryKey: getListPublicBlogCategoriesQueryKey() }),
    client.invalidateQueries({ queryKey: getListAdminBlogPostsQueryKey() }),
  ]);
  const describe = (error: unknown, action: string) => errorStatus(error) === 409
    ? { title: `${action} failed: that slug is already used by another category.`, body: 'Choose a different slug.' }
    : { title: `${action} failed.`, body: 'Nothing was changed.' };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const finalSlug = slug || slugify(name);
    const problem = validate(name, finalSlug);
    if (problem) { setNotice({ tone: 'error', title: problem }); return; }
    setNotice({ tone: 'pending', title: 'Creating category…' });
    try {
      const created = await create.mutateAsync({ data: { name: name.trim(), slug: finalSlug } });
      await refresh();
      setName(''); setSlug(''); setSlugTouched(false);
      setNotice({ tone: 'success', title: `“${created.name}” created.` });
    } catch (e) { setNotice({ tone: 'error', ...describe(e, 'Create'), details: safeErrorDetails(e) }); }
  };
  const saveEdit = async () => {
    if (!editing) return;
    const problem = validate(editing.name, editing.slug);
    if (problem) { setNotice({ tone: 'error', title: problem }); return; }
    setNotice({ tone: 'pending', title: 'Saving category…' });
    try {
      const saved = await update.mutateAsync({ categoryId: editing.id, data: { name: editing.name.trim(), slug: editing.slug } });
      await refresh();
      setEditing(null);
      setNotice({ tone: 'success', title: `“${saved.name}” updated. Category links on /blog use the new slug.` });
    } catch (e) { setNotice({ tone: 'error', ...describe(e, 'Update'), details: safeErrorDetails(e) }); }
  };
  const doDelete = async (category: BlogCategory) => {
    setConfirmId(null);
    setNotice({ tone: 'pending', title: `Deleting “${category.name}”…` });
    try {
      await remove.mutateAsync({ categoryId: category.id });
      await refresh();
      setNotice({ tone: 'success', title: `“${category.name}” deleted.` });
    } catch (e) {
      setNotice(errorStatus(e) === 409
        ? { tone: 'warning', title: `“${category.name}” is still assigned to posts.`, body: 'Open those posts (filter the post list by this category), choose another category and save them, then delete this one.', details: safeErrorDetails(e) }
        : { tone: 'error', title: 'Category could not be deleted.', details: safeErrorDetails(e) });
    }
  };

  return <div className="grid gap-6 p-4 sm:p-6 lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)]" data-testid="blog-category-manager">
    <form onSubmit={(e) => void submit(e)} className="h-fit space-y-3 rounded-2xl border border-card-border bg-[#f6f9f7] p-4">
      <p className="font-mono text-[9px] uppercase tracking-[.16em] text-primary">New category</p>
      <label className="block text-[11px] font-semibold text-muted-foreground">Name<input value={name} maxLength={80} onChange={(e) => { setName(e.target.value); if (!slugTouched) setSlug(slugify(e.target.value).slice(0, 120)); }} placeholder="Guides and Tutorials" className="blog-input mt-1" data-testid="input-category-name" /></label>
      <label className="block text-[11px] font-semibold text-muted-foreground">Slug <span className="font-mono font-normal">/blog?category={slug || '…'}</span><input value={slug} maxLength={120} onChange={(e) => { setSlug(e.target.value.toLowerCase()); setSlugTouched(true); }} className="blog-input mt-1 font-mono" data-testid="input-category-slug" /></label>
      <button type="submit" disabled={create.isPending} className="blog-btn-primary w-full" data-testid="button-create-category"><FolderPlus className="h-4 w-4" />{create.isPending ? 'Creating…' : 'Add category'}</button>
    </form>

    <div className="space-y-3">
      {notice && <Callout tone={notice.tone} title={notice.title} details={notice.details} testId="status-category-notice">{notice.body}</Callout>}
      {loading ? <div role="status" className="space-y-2">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-14 rounded-xl" />)}</div>
        : error ? <Callout tone="error" title="Categories could not load." details={safeErrorDetails(error)} action={<button type="button" className="blog-btn min-h-8 bg-white" onClick={onRetry}>Retry</button>} />
          : !categories.length ? <div className="grid justify-items-center rounded-2xl border border-dashed border-border px-6 py-12 text-center" data-testid="empty-categories"><Tags className="h-7 w-7 text-primary/60" /><p className="font-display mt-3 font-bold">No categories yet</p><p className="mt-1 max-w-sm text-xs text-muted-foreground">Readers filter the blog by category, and publishing requires one. Start with the topics you write about most, e.g. “Guides and Tutorials” or “Platform Updates”.</p></div>
            : <ul className="divide-y divide-border/70 overflow-hidden rounded-2xl border border-card-border bg-card">
              {categories.map((c) => <li key={c.id} className="p-3 sm:px-4" data-testid={`row-category-${c.id}`}>
                {editing?.id === c.id ? <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-center">
                  <input aria-label="Category name" value={editing.name} maxLength={80} onChange={(e) => setEditing({ ...editing, name: e.target.value })} className="blog-input" data-testid="input-edit-category-name" />
                  <input aria-label="Category slug" value={editing.slug} maxLength={120} onChange={(e) => setEditing({ ...editing, slug: e.target.value.toLowerCase() })} className="blog-input font-mono" data-testid="input-edit-category-slug" />
                  <div className="flex gap-1"><button type="button" onClick={() => void saveEdit()} disabled={update.isPending} className="blog-btn-primary min-h-9 px-3" data-testid="button-save-category"><Check className="h-4 w-4" />{update.isPending ? 'Saving…' : 'Save'}</button><button type="button" aria-label="Cancel edit" onClick={() => setEditing(null)} className="blog-btn min-h-9 px-2.5"><X className="h-4 w-4" /></button></div>
                </div> : <div className="flex items-center gap-3">
                  <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{c.name}</p><p className="truncate font-mono text-[10px] text-muted-foreground">{c.slug}</p></div>
                  {confirmId === c.id ? <div className="flex items-center gap-1.5 blog-panel-in"><span className="text-[11px] font-semibold text-destructive">Delete?</span><button type="button" onClick={() => void doDelete(c)} className="blog-btn min-h-8 border-destructive/40 px-2.5 text-destructive" data-testid={`button-confirm-delete-category-${c.id}`}>Delete</button><button type="button" onClick={() => setConfirmId(null)} className="blog-btn min-h-8 px-2.5">Cancel</button></div>
                    : <div className="flex gap-1"><button type="button" aria-label={`Edit ${c.name}`} onClick={() => setEditing({ id: c.id, name: c.name, slug: c.slug })} className="blog-btn min-h-8 px-2.5" data-testid={`button-edit-category-${c.id}`}><Pencil className="h-3.5 w-3.5" /></button><button type="button" aria-label={`Delete ${c.name}`} onClick={() => setConfirmId(c.id)} disabled={remove.isPending} className="blog-btn min-h-8 px-2.5 text-destructive" data-testid={`button-delete-category-${c.id}`}><Trash2 className="h-3.5 w-3.5" /></button></div>}
                </div>}
              </li>)}
            </ul>}
    </div>
  </div>;
}
