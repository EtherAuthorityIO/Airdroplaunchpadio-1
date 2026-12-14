import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Check, Edit3, FolderOpen, Plus, Trash2, X } from 'lucide-react';
import {
  getListAdminBrowserPushCategoriesQueryKey,
  useCreateAdminBrowserPushCategory,
  useDeleteAdminBrowserPushCategory,
  useListAdminBrowserPushCategories,
  useUpdateAdminBrowserPushCategory,
} from '@workspace/api-client-react';
import type { BrowserPushCategory } from '@workspace/api-client-react';
import { safeErrorDetails } from '@/lib/error-feedback';
import { ConfirmDialog, nf, PushErrorPanel } from './push-shared';

export default function PushCategories({ onSelectCategory }: { onSelectCategory: (categoryId: string) => void }) {
  const client = useQueryClient();
  const list = useListAdminBrowserPushCategories({ query: { queryKey: getListAdminBrowserPushCategoriesQueryKey() } });
  const createCat = useCreateAdminBrowserPushCategory();
  const updateCat = useUpdateAdminBrowserPushCategory();
  const deleteCat = useDeleteAdminBrowserPushCategory();

  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [editing, setEditing] = useState<BrowserPushCategory | null>(null);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editEnabled, setEditEnabled] = useState(true);
  const [confirmDelete, setConfirmDelete] = useState<BrowserPushCategory | null>(null);
  const [notice, setNotice] = useState('');
  const [fail, setFail] = useState<{ title: string; detail: string } | null>(null);

  const refresh = () => client.invalidateQueries({ queryKey: getListAdminBrowserPushCategoriesQueryKey() });

  const handleCreate = (event: React.FormEvent) => {
    event.preventDefault();
    setFail(null); setNotice('');
    if (newName.trim().length < 2) { setFail({ title: 'Category name required', detail: 'Enter at least 2 characters.' }); return; }
    createCat.mutate({ data: { name: newName.trim(), description: newDesc.trim() || null, enabled: true } }, {
      onSuccess: () => { setNewName(''); setNewDesc(''); setNotice('Category created.'); void refresh(); },
      onError: (e) => setFail({ title: 'Category could not be created.', detail: safeErrorDetails(e) }),
    });
  };

  const startEdit = (cat: BrowserPushCategory) => {
    setEditing(cat); setEditName(cat.name); setEditDesc(cat.description ?? ''); setEditEnabled(cat.enabled); setFail(null); setNotice('');
  };

  const saveEdit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    updateCat.mutate({ categoryId: editing.id, data: { name: editName.trim(), description: editDesc.trim() || null, enabled: editEnabled } }, {
      onSuccess: () => { setEditing(null); setNotice('Category updated. Existing notification records remain intact.'); void refresh(); },
      onError: (e) => setFail({ title: 'Category could not be updated.', detail: safeErrorDetails(e) }),
    });
  };

  const toggleEnabled = (cat: BrowserPushCategory) => {
    updateCat.mutate({ categoryId: cat.id, data: { name: cat.name, description: cat.description ?? null, enabled: !cat.enabled } }, {
      onSuccess: () => { setNotice(cat.enabled ? 'Category disabled.' : 'Category enabled.'); void refresh(); },
      onError: (e) => setFail({ title: 'Category status could not be updated.', detail: safeErrorDetails(e) }),
    });
  };

  const runDelete = () => {
    if (!confirmDelete) return;
    deleteCat.mutate({ categoryId: confirmDelete.id }, {
      onSuccess: () => { setConfirmDelete(null); setNotice('Unused category deleted.'); void refresh(); },
      onError: (e) => { setConfirmDelete(null); setFail({ title: 'Category could not be deleted.', detail: safeErrorDetails(e) }); },
    });
  };

  return <div className="space-y-5 p-5 sm:p-6" data-testid="section-push-categories">
    {fail && <PushErrorPanel title={fail.title} detail={fail.detail} onDismiss={() => setFail(null)} testId="error-push-categories" />}
    {notice && <p role="status" className="rounded-xl border border-primary/20 bg-primary/[.05] p-3 text-xs text-primary" data-testid="status-push-categories">{notice}</p>}

    <form onSubmit={handleCreate} className="grid gap-3 rounded-xl border border-border p-4 sm:grid-cols-[1fr_1.4fr_auto] sm:items-end" data-testid="form-push-category-create">
      <label className="block text-xs font-semibold text-muted-foreground">New category name
        <input className="blog-input mt-1" maxLength={60} value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. Security Alert" data-testid="input-push-category-name" />
      </label>
      <label className="block text-xs font-semibold text-muted-foreground">Description (optional)
        <input className="blog-input mt-1" maxLength={200} value={newDesc} onChange={(e) => setNewDesc(e.target.value)} placeholder="Short guidance for admins" data-testid="input-push-category-desc" />
      </label>
      <button type="submit" disabled={createCat.isPending} className="blog-btn-primary" data-testid="button-push-category-add"><Plus className="h-4 w-4" />{createCat.isPending ? 'Adding…' : 'Add category'}</button>
    </form>

    {list.isLoading ? <div role="status" aria-label="Loading categories" className="space-y-2">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-14 rounded-lg" />)}</div>
      : list.isError ? <PushErrorPanel title="Categories could not load." detail={safeErrorDetails(list.error)} onRetry={() => list.refetch()} />
      : <div className="divide-y divide-border/70 rounded-xl border border-border">
        {list.data?.items.map((cat) => <div key={cat.id} className="flex flex-wrap items-center justify-between gap-3 p-4" data-testid={`row-push-category-${cat.slug}`}>
          {editing?.id === cat.id ? <form onSubmit={saveEdit} className="grid w-full gap-2 sm:grid-cols-[1fr_1.4fr_auto_auto]">
            <input className="blog-input !min-h-9 text-xs" maxLength={60} value={editName} onChange={(e) => setEditName(e.target.value)} aria-label="Edit category name" />
            <input className="blog-input !min-h-9 text-xs" maxLength={200} value={editDesc} onChange={(e) => setEditDesc(e.target.value)} aria-label="Edit category description" />
            <label className="inline-flex items-center gap-1.5 text-xs"><input type="checkbox" checked={editEnabled} onChange={(e) => setEditEnabled(e.target.checked)} />Enabled</label>
            <div className="flex gap-1.5">
              <button type="submit" disabled={updateCat.isPending} className="blog-btn-primary !min-h-9"><Check className="h-3.5 w-3.5" />Save</button>
              <button type="button" onClick={() => setEditing(null)} className="blog-btn !min-h-9"><X className="h-3.5 w-3.5" /></button>
            </div>
          </form> : <>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-bold">{cat.name}</p>
                <span className={`rounded-full px-2 py-0.5 font-mono text-[9px] font-semibold uppercase ${cat.enabled ? 'bg-emerald-50 text-emerald-900' : 'bg-muted text-muted-foreground'}`}>{cat.enabled ? 'Enabled' : 'Disabled'}</span>
                <span className="font-mono text-[10px] text-muted-foreground">{nf(cat.notificationCount)} notifications</span>
              </div>
              {cat.description && <p className="mt-1 text-xs text-muted-foreground">{cat.description}</p>}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button type="button" onClick={() => onSelectCategory(cat.id)} className="blog-btn !min-h-8 text-xs" data-testid={`button-push-category-history-${cat.slug}`}><FolderOpen className="h-3.5 w-3.5" />History</button>
              <button type="button" onClick={() => startEdit(cat)} className="blog-btn !min-h-8 text-xs"><Edit3 className="h-3.5 w-3.5" />Edit</button>
              <button type="button" onClick={() => toggleEnabled(cat)} disabled={updateCat.isPending} className="blog-btn !min-h-8 text-xs">{cat.enabled ? 'Disable' : 'Enable'}</button>
              <button type="button" onClick={() => setConfirmDelete(cat)} disabled={cat.notificationCount > 0 || deleteCat.isPending} title={cat.notificationCount > 0 ? 'Categories in use cannot be deleted; disable instead.' : undefined} className="blog-btn !min-h-8 border-rose-200 text-xs text-rose-800 hover:!bg-rose-50 disabled:opacity-40"><Trash2 className="h-3.5 w-3.5" /></button>
            </div>
          </>}
        </div>)}
      </div>}

    <ConfirmDialog open={!!confirmDelete} title="Delete unused category?" confirmLabel="Delete category" pending={deleteCat.isPending} onConfirm={runDelete} onCancel={() => setConfirmDelete(null)} testId="dialog-push-category-delete">
      <p>Category <strong className="text-foreground">{confirmDelete?.name}</strong> has zero notifications and will be permanently removed.</p>
    </ConfirmDialog>
  </div>;
}
