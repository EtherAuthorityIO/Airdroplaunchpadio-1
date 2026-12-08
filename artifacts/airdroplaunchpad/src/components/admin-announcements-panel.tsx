import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getListAdminDashboardAnnouncementsQueryKey,
  useCreateAdminDashboardAnnouncement,
  useDeleteAdminDashboardAnnouncement,
  useListAdminDashboardAnnouncements,
  usePublishAdminDashboardAnnouncement,
  useUpdateAdminDashboardAnnouncement,
} from '@workspace/api-client-react';
import type { DashboardAnnouncement } from '@workspace/api-client-react';
import { Bell, Check, Copy, LoaderCircle, Megaphone, Pencil, Plus, Send, Trash2, X } from 'lucide-react';
import QueryErrorNotice from '@/components/query-error-notice';
import { safeErrorDetails } from '@/lib/error-feedback';
import { AdminFieldError, AdminGuidance } from '@/components/admin-guidance';

const card = 'rounded-2xl border border-card-border bg-card shadow-sm';
const control = 'w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring';
const date = (value: string | null) => value
  ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
  : '—';

export default function AdminAnnouncementsPanel() {
  const client = useQueryClient();
  const announcements = useListAdminDashboardAnnouncements({
    query: { queryKey: getListAdminDashboardAnnouncementsQueryKey(), refetchInterval: 15000 },
  });
  const create = useCreateAdminDashboardAnnouncement();
  const update = useUpdateAdminDashboardAnnouncement();
  const publish = usePublishAdminDashboardAnnouncement();
  const remove = useDeleteAdminDashboardAnnouncement();
  const [editing, setEditing] = useState<DashboardAnnouncement | null>(null);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{ subject?: string; body?: string }>({});
  const pending = create.isPending || update.isPending;

  const resetForm = () => {
    setEditing(null);
    setSubject('');
    setBody('');
    setFieldErrors({});
  };
  const refresh = async () => {
    await client.invalidateQueries({ queryKey: getListAdminDashboardAnnouncementsQueryKey() });
  };
  const save = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFeedback('');
    setError('');
    const payload = { subject: subject.trim(), body: body.trim() };
    const nextErrors = {
      ...(!payload.subject ? { subject: 'Enter a title before saving.' } : payload.subject.length > 160 ? { subject: 'Keep the title to 160 characters or fewer.' } : {}),
      ...(!payload.body ? { body: 'Enter a message before saving.' } : payload.body.length > 4000 ? { body: 'Keep the message to 4,000 characters or fewer.' } : {}),
    };
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length) {
      setFeedback('Review the highlighted fields before saving.');
      return;
    }
    const onSuccess = async (message: string) => {
      await refresh();
      resetForm();
      setFeedback(message);
    };
    if (editing) {
      update.mutate({ announcementId: editing.id, data: payload }, {
        onSuccess: () => { void onSuccess('Announcement changes saved.'); },
        onError: (reason) => { setFeedback('Announcement could not be updated.'); setError(safeErrorDetails(reason)); },
      });
    } else {
      create.mutate({ data: payload }, {
        onSuccess: () => { void onSuccess('Draft saved. Publish it when it is ready for users.'); },
        onError: (reason) => { setFeedback('Announcement draft could not be saved.'); setError(safeErrorDetails(reason)); },
      });
    }
  };
  const edit = (item: DashboardAnnouncement) => {
    setEditing(item);
    setSubject(item.subject);
    setBody(item.body);
    setFieldErrors({});
    setFeedback('');
    setError('');
  };
  const publishItem = (item: DashboardAnnouncement) => {
    if (!window.confirm(`Publish “${item.subject}” to all active accounts?`)) return;
    setFeedback('');
    setError('');
    publish.mutate({ announcementId: item.id }, {
      onSuccess: async () => { await refresh(); setFeedback('Announcement published to active accounts.'); },
      onError: (reason) => { setFeedback('Announcement could not be published.'); setError(safeErrorDetails(reason)); },
    });
  };
  const deleteItem = (item: DashboardAnnouncement) => {
    const consequence = item.status === 'published'
      ? ' This also removes it from users’ inboxes.'
      : '';
    if (!window.confirm(`Delete “${item.subject}”?${consequence}`)) return;
    setFeedback('');
    setError('');
    remove.mutate({ announcementId: item.id }, {
      onSuccess: async () => {
        await refresh();
        if (editing?.id === item.id) resetForm();
        setFeedback('Announcement deleted.');
      },
      onError: (reason) => { setFeedback('Announcement could not be deleted.'); setError(safeErrorDetails(reason)); },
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

  return <section className={`${card} overflow-hidden`} data-testid="section-admin-announcements">
    <header className="flex flex-wrap items-start justify-between gap-4 border-b border-border/70 p-5 sm:p-6">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 place-items-center rounded-xl bg-primary/10 text-primary"><Megaphone className="h-5 w-5" /></span>
        <div><p className="font-mono text-[9px] uppercase tracking-[.15em] text-primary">User Panel inbox</p><h2 className="font-display mt-1 text-xl font-bold">Dashboard announcements</h2><p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">Publish an in-app notice to active accounts. Editing a published notice updates its inbox copies; deleting it removes them.</p></div>
      </div>
      {announcements.data && <span className="rounded-full bg-muted px-3 py-1.5 font-mono text-[10px]">{announcements.data.items.length} notices</span>}
    </header>

    <div className="px-5 pt-4 sm:px-6">
      <AdminGuidance
        purpose="Create or revise an in-app notice, then publish it to active accounts when it is ready."
        scope="Published notices appear in active accounts’ User Panel inboxes; editing updates their existing inbox copies and deleting removes them."
        confirm="Save draft to keep it unpublished; use Publish on the saved notice to distribute it. The operation status appears only after the API confirms success."
      />
    </div>
    <form onSubmit={save} className="space-y-3 border-b border-border/70 p-5 sm:p-6" data-testid="form-dashboard-announcement">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-bold">{editing ? `Edit ${editing.status} announcement` : 'Create a draft'}</h3>
        {editing && <button type="button" onClick={resetForm} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-semibold hover:bg-secondary" data-testid="button-cancel-announcement-edit"><X className="h-3.5 w-3.5" />Cancel edit</button>}
      </div>
      <label className="block text-xs font-semibold text-muted-foreground">Title
         <input required minLength={1} maxLength={160} value={subject} onInvalid={() => setFieldErrors((current) => ({ ...current, subject: 'Enter a title before saving.' }))} onChange={(event) => { setSubject(event.target.value); setFieldErrors((current) => ({ ...current, subject: undefined })); }} aria-invalid={!!fieldErrors.subject} aria-describedby={fieldErrors.subject ? 'announcement-subject-error' : undefined} className={`${control} mt-1.5`} placeholder="A short announcement title" data-testid="input-announcement-subject" />
         {fieldErrors.subject && <AdminFieldError id="announcement-subject-error">{fieldErrors.subject}</AdminFieldError>}
      </label>
      <label className="block text-xs font-semibold text-muted-foreground">Message
         <textarea required minLength={1} maxLength={4000} value={body} onInvalid={() => setFieldErrors((current) => ({ ...current, body: 'Enter a message before saving.' }))} onChange={(event) => { setBody(event.target.value); setFieldErrors((current) => ({ ...current, body: undefined })); }} aria-invalid={!!fieldErrors.body} aria-describedby={fieldErrors.body ? 'announcement-body-error' : undefined} className={`${control} mt-1.5 min-h-28 resize-y`} placeholder="Write the notice users will see in their dashboard." data-testid="input-announcement-body" />
         {fieldErrors.body && <AdminFieldError id="announcement-body-error">{fieldErrors.body}</AdminFieldError>}
      </label>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[10px] text-muted-foreground">{subject.length}/160 title characters · {body.length}/4000 message characters</p>
        <button type="submit" disabled={pending} aria-busy={pending} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 text-xs font-bold text-primary-foreground disabled:opacity-50" data-testid="button-save-announcement">
          {pending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : editing ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
          {pending ? 'Saving…' : editing ? 'Save changes' : 'Save draft'}
        </button>
      </div>
    </form>

    {feedback && <div role={error ? 'alert' : 'status'} className={`flex flex-wrap items-center gap-2 border-b border-border/70 px-5 py-3 text-xs ${error ? 'bg-amber-50 text-amber-950' : 'bg-primary/[.04] text-primary'}`}>
      <span>{feedback}</span>
      {error && <><code className="w-full break-words font-mono text-[10px]">{error}</code><button type="button" onClick={() => void copyError()} className="inline-flex min-h-8 items-center gap-1 rounded-md border border-current/20 px-2 font-semibold"><Copy className="h-3 w-3" />Copy details</button></>}
    </div>}

    {announcements.isLoading ? <div role="status" className="space-y-3 p-5"><div className="skeleton h-16 rounded-xl" /><div className="skeleton h-16 rounded-xl" /></div>
      : announcements.isError ? <div className="p-5"><QueryErrorNotice title="Dashboard announcements could not load." error={announcements.error} onRetry={() => announcements.refetch()} /></div>
        : !announcements.data?.items.length ? <div className="grid justify-items-center px-6 py-10 text-center"><Bell className="h-7 w-7 text-muted-foreground/50" /><p className="mt-3 text-sm font-semibold">No dashboard announcements yet</p><p className="mt-1 text-xs text-muted-foreground">Saved drafts and published notices will appear here.</p></div>
          : <div className="divide-y divide-border/70">{announcements.data.items.map((item) => {
            const actionPending = publish.isPending || remove.isPending;
            return <article key={item.id} className="grid gap-3 p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:p-5" data-testid={`admin-announcement-${item.id}`}>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2"><h3 className="break-words text-sm font-bold">{item.subject}</h3><span className={`rounded-full px-2 py-1 font-mono text-[9px] uppercase ${item.status === 'published' ? 'bg-emerald-50 text-emerald-800' : 'bg-muted text-muted-foreground'}`}>{item.status}</span></div>
                <p className="mt-1 whitespace-pre-wrap break-words text-xs leading-5 text-muted-foreground">{item.body}</p>
                <p className="mt-2 font-mono text-[9px] text-muted-foreground">{item.status === 'published' ? 'Published' : 'Updated'} · {date(item.publishedAt ?? item.updatedAt)}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => edit(item)} disabled={actionPending || pending} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-semibold hover:bg-secondary disabled:opacity-50" data-testid={`button-edit-announcement-${item.id}`}><Pencil className="h-3.5 w-3.5" />Edit</button>
                {item.status === 'draft' && <button type="button" onClick={() => publishItem(item)} disabled={actionPending || pending} aria-busy={publish.isPending} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground disabled:opacity-50" data-testid={`button-publish-announcement-${item.id}`}>{publish.isPending ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}{publish.isPending ? 'Publishing…' : 'Publish'}</button>}
                <button type="button" onClick={() => deleteItem(item)} disabled={actionPending || pending} aria-busy={remove.isPending} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-rose-200 px-3 text-xs font-semibold text-rose-800 hover:bg-rose-50 disabled:opacity-50" data-testid={`button-delete-announcement-${item.id}`}>{remove.isPending ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}{remove.isPending ? 'Deleting…' : 'Delete'}</button>
              </div>
            </article>;
          })}</div>}
  </section>;
}
