import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Archive, Ban, CalendarClock, Check, Copy, ImagePlus, Lock, RotateCcw, Save, Send, Trash2, Upload, Users, X } from 'lucide-react';
import {
  getGetAdminBrowserPushAudienceEstimateQueryKey,
  getGetAdminBrowserPushNotificationQueryKey,
  getListAdminBrowserPushCategoriesQueryKey,
  getListAdminBrowserPushNotificationsQueryKey,
  getGetAdminBrowserPushAnalyticsQueryKey,
  useArchiveAdminBrowserPushNotification,
  useCancelAdminBrowserPushNotification,
  useCreateAdminBrowserPushNotification,
  useDeleteAdminBrowserPushNotification,
  useDuplicateAdminBrowserPushNotification,
  useGetAdminBrowserPushAudienceEstimate,
  useGetAdminBrowserPushNotification,
  useListAdminBrowserPushCategories,
  useRestoreAdminBrowserPushNotification,
  useSendAdminBrowserPushNotification,
  useUpdateAdminBrowserPushNotification,
  useRequestAdminBrowserPushMediaUpload,
  useConfirmAdminBrowserPushMediaUpload,
} from '@workspace/api-client-react';
import type {
  BrowserPushAudienceType,
  BrowserPushNotification,
  BrowserPushNotificationWrite,
  BrowserPushUploadRequestContentType,
} from '@workspace/api-client-react';
import { safeErrorDetails } from '@/lib/error-feedback';
import { AUDIENCE_OPTIONS, audienceLabel, ConfirmDialog, CountGrid, localTimeZone, nf, pushDate, PushErrorPanel, StatusPill, STATUS_META } from './push-shared';
import PushDeliveries from './push-deliveries';
import PushPreview from './push-preview';

interface FormState {
  title: string;
  message: string;
  destinationUrl: string;
  categoryId: string | null;
  audienceType: BrowserPushAudienceType;
  mediaId: string | null;
  mediaKind: 'image' | 'icon';
  status: 'draft' | 'scheduled';
  scheduledLocal: string;
}
const EMPTY: FormState = {
  title: '',
  message: '',
  destinationUrl: '',
  categoryId: null,
  audienceType: 'all_subscribed',
  mediaId: null,
  mediaKind: 'image',
  status: 'draft',
  scheduledLocal: '',
};
const MAX_BYTES = 5_242_880;
const TYPES = ['image/png', 'image/jpeg', 'image/webp'];

const toLocalInput = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
const fromNotification = (n: BrowserPushNotification): FormState => ({
  title: n.title,
  message: n.message,
  destinationUrl: n.destinationUrl ?? '',
  categoryId: n.categoryId ?? null,
  audienceType: n.audienceType ?? 'all_subscribed',
  mediaId: n.mediaId,
  mediaKind: n.mediaKind,
  status: n.status === 'scheduled' ? 'scheduled' : 'draft',
  scheduledLocal: toLocalInput(n.scheduledAt),
});
const same = (a: FormState, b: FormState) => JSON.stringify(a) === JSON.stringify(b);

function putFile(url: string, file: File, onProgress: (n: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.setRequestHeader('Content-Type', file.type);
    xhr.upload.onprogress = (event) => { if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100)); };
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`Storage upload was rejected (HTTP ${xhr.status}).`)));
    xhr.onerror = () => reject(new Error('Storage upload failed due to a network error.'));
    xhr.send(file);
  });
}

export interface PushEditorProps {
  initialId: string | null;
  sendBlockedReason: string | null;
  onIdAssigned: (id: string) => void;
  onDirtyChange: (dirty: boolean) => void;
  onClose: () => void;
  onDeleted: () => void;
}

export default function PushEditor({ initialId, sendBlockedReason, onIdAssigned, onDirtyChange, onClose, onDeleted }: PushEditorProps) {
  const client = useQueryClient();
  const [id, setId] = useState<string | null>(initialId);
  const detail = useGetAdminBrowserPushNotification(id ?? '', { query: {
    enabled: !!id,
    queryKey: getGetAdminBrowserPushNotificationQueryKey(id ?? ''),
    refetchInterval: (query) => query.state.data?.status === 'sending' ? 5000 : false,
  } });
  const categories = useListAdminBrowserPushCategories({ query: { queryKey: getListAdminBrowserPushCategoriesQueryKey() } });
  const createN = useCreateAdminBrowserPushNotification();
  const updateN = useUpdateAdminBrowserPushNotification();
  const deleteN = useDeleteAdminBrowserPushNotification();
  const sendN = useSendAdminBrowserPushNotification();
  const duplicateN = useDuplicateAdminBrowserPushNotification();
  const cancelN = useCancelAdminBrowserPushNotification();
  const archiveN = useArchiveAdminBrowserPushNotification();
  const restoreN = useRestoreAdminBrowserPushNotification();
  const requestUpload = useRequestAdminBrowserPushMediaUpload();
  const confirmUpload = useConfirmAdminBrowserPushMediaUpload();

  const [form, setForm] = useState<FormState>(EMPTY);
  const [baseline, setBaseline] = useState<FormState>(EMPTY);
  const [version, setVersion] = useState<number | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState<{ title: string; detail: string } | null>(null);
  const [fieldError, setFieldError] = useState('');
  const [uploadError, setUploadError] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [confirm, setConfirm] = useState<'send' | 'cancel' | 'delete' | null>(null);
  const initFor = useRef<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const audienceEstimate = useGetAdminBrowserPushAudienceEstimate({ audienceType: form.audienceType }, {
    query: { queryKey: getGetAdminBrowserPushAudienceEstimateQueryKey({ audienceType: form.audienceType }) },
  });

  const apply = (n: BrowserPushNotification) => {
    const f = fromNotification(n);
    setForm(f); setBaseline(f); setVersion(n.version); setPreview(n.mediaPreviewUrl);
  };
  const dirty = !same(form, baseline);
  useEffect(() => {
    const n = detail.data;
    if (!n || !id || n.id !== id) return;
    if (initFor.current !== id) { initFor.current = id; apply(n); return; }
    if (!dirty && (version === null || n.version > version)) apply(n);
  }, [detail.data, id, dirty, version]);
  const dirtyCb = useRef(onDirtyChange);
  dirtyCb.current = onDirtyChange;
  useEffect(() => { dirtyCb.current(dirty); }, [dirty]);

  const server = detail.data;
  const status = id ? server?.status : 'draft';
  const isArchived = Boolean(server?.archivedAt);
  const editable = !id || (!isArchived && (status ? STATUS_META[status].editable : false));
  const currentVersion = version ?? server?.version ?? null;
  const busy = createN.isPending || updateN.isPending || progress !== null;
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => { setForm((f) => ({ ...f, [key]: value })); setNotice(''); setFieldError(''); };

  const refreshLists = () => Promise.all([
    client.invalidateQueries({ queryKey: getListAdminBrowserPushNotificationsQueryKey() }),
    client.invalidateQueries({ queryKey: getGetAdminBrowserPushAnalyticsQueryKey() }),
    client.invalidateQueries({ queryKey: getListAdminBrowserPushCategoriesQueryKey() }),
  ]);

  const selectedCategoryName = categories.data?.items.find((c) => c.id === form.categoryId)?.name ?? server?.categoryName ?? null;

  const save = () => {
    setError(null); setNotice('');
    if (!form.title.trim() || !form.message.trim()) { setFieldError('Title and message are both required before the server will accept a draft.'); return; }
    const url = form.destinationUrl.trim();
    if (url && !/^https:\/\//i.test(url) && !url.startsWith('/')) { setFieldError('Destination URL must start with https:// or be a site path beginning with /.'); return; }
    let scheduledAt: string | null = null;
    if (form.status === 'scheduled') {
      const when = form.scheduledLocal ? new Date(form.scheduledLocal) : null;
      if (!when || Number.isNaN(when.getTime()) || when.getTime() <= Date.now() + 30_000) { setFieldError(`Choose a future date and time (${localTimeZone}) to schedule.`); return; }
      scheduledAt = when.toISOString();
    }
    const data: BrowserPushNotificationWrite = {
      title: form.title.trim(),
      message: form.message.trim(),
      destinationUrl: url || null,
      categoryId: form.categoryId,
      audienceType: form.audienceType,
      mediaId: form.mediaId,
      mediaKind: form.mediaKind,
      status: form.status,
      scheduledAt,
    };
    const onError = (e: unknown) => setError({ title: 'Changes were not saved. Your edits are still here.', detail: safeErrorDetails(e) });
    const savedMsg = form.status === 'scheduled' ? `Saved and scheduled for ${pushDate(scheduledAt)}. Nothing was sent now.` : 'Draft saved. Nothing was sent.';
    if (!id) {
      createN.mutate({ data }, { onError, onSuccess: (n) => {
        initFor.current = n.id; setId(n.id); apply(n); onIdAssigned(n.id);
        client.setQueryData(getGetAdminBrowserPushNotificationQueryKey(n.id), n);
        void refreshLists();
        setNotice(`${savedMsg} You can now upload an image or icon.`);
      } });
      return;
    }
    if (currentVersion === null) return;
    updateN.mutate({ notificationId: id, data: { ...data, expectedVersion: currentVersion } }, { onError, onSuccess: (n) => {
      apply(n); client.setQueryData(getGetAdminBrowserPushNotificationQueryKey(n.id), n); void refreshLists(); setNotice(savedMsg);
    } });
  };

  const upload = async (file: File) => {
    setUploadError(''); setNotice('');
    if (!id) { setUploadError('Save the draft first. Media can only be attached to a saved notification.'); return; }
    if (!TYPES.includes(file.type)) { setUploadError('Use a PNG, JPEG or WebP file.'); return; }
    if (file.size > MAX_BYTES) { setUploadError('File is larger than 5 MB.'); return; }
    setProgress(0);
    try {
      const ticket = await requestUpload.mutateAsync({ notificationId: id, data: { contentType: file.type as BrowserPushUploadRequestContentType, size: file.size } });
      await putFile(ticket.uploadURL, file, setProgress);
      const media = await confirmUpload.mutateAsync({ mediaId: ticket.mediaId });
      setForm((f) => ({ ...f, mediaId: media.id }));
      setPreview(media.previewUrl);
      setNotice('Media uploaded and confirmed. Save the notification to attach it.');
    } catch (e) {
      setUploadError(safeErrorDetails(e) || 'Upload failed.');
    } finally {
      setProgress(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  };
  const removeMedia = () => { set('mediaId', null); setPreview(null); setUploadError(''); };

  const doSend = () => {
    if (!id || currentVersion === null) return;
    sendN.mutate({ notificationId: id, data: { expectedVersion: currentVersion } }, {
      onSuccess: (n) => { setConfirm(null); apply(n); client.setQueryData(getGetAdminBrowserPushNotificationQueryKey(n.id), n); void refreshLists(); setNotice('Send queued. Devices are being handed to push providers; this is not confirmed delivery.'); },
      onError: (e) => { setConfirm(null); setError({ title: 'Send was not queued.', detail: safeErrorDetails(e) }); },
    });
  };
  const doCancelSchedule = () => {
    if (!id || currentVersion === null) return;
    cancelN.mutate({ notificationId: id, data: { expectedVersion: currentVersion } }, {
      onSuccess: (n) => { setConfirm(null); apply(n); client.setQueryData(getGetAdminBrowserPushNotificationQueryKey(n.id), n); void refreshLists(); setNotice('Scheduled notification cancelled before dispatch.'); },
      onError: (e) => { setConfirm(null); setError({ title: 'Schedule could not be cancelled.', detail: safeErrorDetails(e) }); },
    });
  };
  const doDuplicate = () => {
    if (!id) return;
    duplicateN.mutate({ notificationId: id }, {
      onSuccess: (n) => {
        initFor.current = n.id; setId(n.id); apply(n); onIdAssigned(n.id);
        client.setQueryData(getGetAdminBrowserPushNotificationQueryKey(n.id), n);
        void refreshLists();
        setNotice('Duplicated into a new draft. The original record and delivery history remain untouched.');
      },
      onError: (e) => setError({ title: 'Could not duplicate notification.', detail: safeErrorDetails(e) }),
    });
  };
  const doArchive = () => {
    if (!id || currentVersion === null) return;
    archiveN.mutate({ notificationId: id, data: { expectedVersion: currentVersion } }, {
      onSuccess: (n) => { apply(n); client.setQueryData(getGetAdminBrowserPushNotificationQueryKey(n.id), n); void refreshLists(); setNotice('Notification archived. Historical delivery records are preserved.'); },
      onError: (e) => setError({ title: 'Notification could not be archived.', detail: safeErrorDetails(e) }),
    });
  };
  const doRestore = () => {
    if (!id || currentVersion === null) return;
    restoreN.mutate({ notificationId: id, data: { expectedVersion: currentVersion } }, {
      onSuccess: (n) => { apply(n); client.setQueryData(getGetAdminBrowserPushNotificationQueryKey(n.id), n); void refreshLists(); setNotice('Notification restored from archive.'); },
      onError: (e) => setError({ title: 'Notification could not be restored.', detail: safeErrorDetails(e) }),
    });
  };
  const doDelete = () => {
    if (!id || currentVersion === null) return;
    deleteN.mutate({ notificationId: id, data: { expectedVersion: currentVersion } }, {
      onSuccess: () => { setConfirm(null); client.removeQueries({ queryKey: getGetAdminBrowserPushNotificationQueryKey(id) }); void refreshLists(); onDeleted(); },
      onError: (e) => { setConfirm(null); setError({ title: 'Notification was not deleted.', detail: safeErrorDetails(e) }); },
    });
  };

  if (id && detail.isLoading) return <div role="status" aria-label="Loading notification" className="space-y-3 p-6"><div className="skeleton h-10 rounded-lg" /><div className="skeleton h-28 rounded-lg" /><div className="skeleton h-40 rounded-lg" /></div>;
  if (id && detail.isError && !server) return <div className="p-6"><PushErrorPanel title="Notification could not load." detail={safeErrorDetails(detail.error)} onRetry={() => detail.refetch()} /></div>;

  const sendDisabledReason = sendBlockedReason
    ?? (!id ? 'Save the draft before sending.' : dirty ? 'Save or discard your changes before sending.' : null);

  return <div className="blog-panel-in grid gap-0 xl:grid-cols-[minmax(0,1fr)_320px]" data-testid="push-editor">
    <div className="min-w-0 space-y-5 p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            {status && <StatusPill status={status} />}
            {isArchived && <StatusPill status="archived" />}
            {selectedCategoryName && <span className="rounded-full bg-primary/10 px-2 py-0.5 font-mono text-[9px] font-semibold uppercase text-primary">{selectedCategoryName}</span>}
            {dirty && <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold text-[#6b6d14]"><span className="blog-dirty-dot" />Unsaved changes</span>}
          </div>
          <h4 className="font-display mt-2 text-xl font-bold">{id ? (server?.title || 'Notification') : 'New browser notification'}</h4>
          {id && <p className="mt-1 font-mono text-[9px] text-muted-foreground">ID {id.slice(0, 8)}… · v{currentVersion} · updated {pushDate(server?.updatedAt)}</p>}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {id && <button type="button" onClick={doDuplicate} disabled={duplicateN.isPending} className="blog-btn !min-h-9" data-testid="button-push-duplicate"><Copy className="h-3.5 w-3.5" />Duplicate</button>}
          <button type="button" onClick={onClose} className="blog-btn !min-h-9" data-testid="button-push-close"><X className="h-3.5 w-3.5" />Close</button>
        </div>
      </div>

      {error && <PushErrorPanel title={error.title} detail={error.detail} onDismiss={() => setError(null)} testId="error-push-editor" />}
      {notice && <p role="status" className="blog-callout flex items-start gap-2 rounded-xl border border-primary/20 bg-primary/[.05] p-3 text-xs text-primary" data-testid="status-push-notice"><Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />{notice}</p>}

      {!editable && server ? <div className="space-y-4">
        <p className="flex items-start gap-2 rounded-xl bg-muted/60 p-3 text-xs text-muted-foreground"><Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />{isArchived ? 'This notification is archived. Restore it to return it to active lists; delivery history is preserved.' : 'This notification has left the draft stage and cannot be edited. Use Duplicate to create a new draft from its content.'}</p>
        <dl className="grid gap-3 rounded-xl border border-border p-4 text-xs sm:grid-cols-3" data-testid="push-delivery-report-meta">
          <div><dt className="text-muted-foreground">Category</dt><dd className="font-semibold">{server.categoryName ?? 'Uncategorized'}</dd></div>
          <div><dt className="text-muted-foreground">Target audience</dt><dd className="font-semibold">{audienceLabel(server.audienceType)}</dd></div>
          <div><dt className="text-muted-foreground">Created by</dt><dd className="font-mono text-[11px]">{server.createdBy ?? 'Admin'}</dd></div>
          <div><dt className="text-muted-foreground">Created</dt><dd className="font-medium">{pushDate(server.createdAt)}</dd></div>
          <div><dt className="text-muted-foreground">Scheduled</dt><dd className="font-medium">{pushDate(server.scheduledAt)}</dd></div>
          <div><dt className="text-muted-foreground">Actual send queued</dt><dd className="font-medium">{pushDate(server.queuedAt)}</dd></div>
          <div><dt className="text-muted-foreground">Finished</dt><dd className="font-medium">{pushDate(server.finishedAt)}</dd></div>
          <div><dt className="text-muted-foreground">Cancelled</dt><dd className="font-medium">{pushDate(server.cancelledAt)}</dd></div>
          <div><dt className="text-muted-foreground">Failure code</dt><dd className="font-mono">{server.failureCode ?? '—'}</dd></div>
        </dl>
        <CountGrid counts={server.counts} />
        <PushDeliveries notificationId={server.id} active={server.status === 'sending'} />
      </div> : <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); save(); }} noValidate>
        <label className="block text-xs font-semibold text-muted-foreground">Title <span className="font-normal">({form.title.length}/120)</span>
          <input className="blog-input mt-1.5" maxLength={120} value={form.title} onChange={(e) => set('title', e.target.value)} aria-invalid={!!fieldError && !form.title.trim()} placeholder="New Airdrop Project Available" data-testid="input-push-title" />
        </label>
        <label className="block text-xs font-semibold text-muted-foreground">Message <span className="font-normal">({form.message.length}/1200)</span>
          <textarea className="blog-input mt-1.5" maxLength={1200} value={form.message} onChange={(e) => set('message', e.target.value)} aria-invalid={!!fieldError && !form.message.trim()} placeholder="Short, factual and verifiable. Never ask for seed phrases or private keys." data-testid="input-push-message" />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-xs font-semibold text-muted-foreground">Category
            <select className="blog-input mt-1.5" value={form.categoryId ?? ''} onChange={(e) => set('categoryId', e.target.value || null)} data-testid="select-push-category">
              <option value="">Uncategorized</option>
              {categories.data?.items.filter((c) => c.enabled || c.id === form.categoryId).map((cat) => (
                <option key={cat.id} value={cat.id}>{cat.name}{!cat.enabled ? ' (disabled)' : ''}</option>
              ))}
            </select>
          </label>
          <label className="block text-xs font-semibold text-muted-foreground">Target audience
            <select className="blog-input mt-1.5" value={form.audienceType} onChange={(e) => set('audienceType', e.target.value as BrowserPushAudienceType)} data-testid="select-push-audience">
              {AUDIENCE_OPTIONS.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
            </select>
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border/80 bg-muted/35 px-3 py-2 text-[11px] text-muted-foreground" data-testid="push-audience-estimate">
          <Users className="h-3.5 w-3.5 text-primary" />
          {audienceEstimate.isLoading ? 'Estimating eligible recipients…'
            : audienceEstimate.data ? <>Estimated eligible subscriptions: <strong className="font-mono text-foreground">{nf(audienceEstimate.data.eligibleSubscriptions)}</strong>{audienceEstimate.data.estimatedUsers > 0 && <> ({nf(audienceEstimate.data.estimatedUsers)} linked user accounts)</>}</>
            : 'Recipient estimate unavailable.'}
        </div>
        <label className="block text-xs font-semibold text-muted-foreground">Destination URL <span className="font-normal">(optional)</span>
          <input className="blog-input mt-1.5" maxLength={1000} value={form.destinationUrl} onChange={(e) => set('destinationUrl', e.target.value)} placeholder="https://… or /discover" data-testid="input-push-url" />
        </label>

        <fieldset className="rounded-xl border border-border p-4">
          <legend className="px-1 text-xs font-bold">Media</legend>
          <div className="flex flex-wrap items-center gap-2">
            <div role="radiogroup" aria-label="Media kind" className="inline-flex rounded-lg border border-border p-0.5">
              {(['image', 'icon'] as const).map((kind) => <button key={kind} type="button" role="radio" aria-checked={form.mediaKind === kind} onClick={() => set('mediaKind', kind)} className={`rounded-md px-3 py-1.5 text-[11px] font-bold capitalize transition-colors ${form.mediaKind === kind ? 'bg-[#17302f] text-[#eef3e4]' : 'text-muted-foreground hover:bg-secondary'}`} data-testid={`button-media-kind-${kind}`}>{kind === 'image' ? 'Large image' : 'Icon'}</button>)}
            </div>
            <input ref={fileRef} type="file" accept={TYPES.join(',')} className="sr-only" id="push-media-file" onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); }} disabled={!id || progress !== null} data-testid="input-push-media" />
            <label htmlFor="push-media-file" aria-disabled={!id || progress !== null} className={`blog-btn !min-h-9 cursor-pointer ${!id || progress !== null ? 'pointer-events-none opacity-45' : ''}`}>{form.mediaId ? <Upload className="h-3.5 w-3.5" /> : <ImagePlus className="h-3.5 w-3.5" />}{form.mediaId ? 'Replace' : 'Upload'}</label>
            {form.mediaId && <button type="button" onClick={removeMedia} className="blog-btn !min-h-9" data-testid="button-push-remove-media"><Trash2 className="h-3.5 w-3.5" />Remove</button>}
          </div>
          {!id && <p className="mt-2 text-[11px] text-muted-foreground" data-testid="text-save-first">Save the draft first. Uploads attach to a saved notification, so title and message are needed before media.</p>}
          <p className="mt-2 text-[10px] text-muted-foreground">PNG, JPEG or WebP up to 5 MB. Uploaded directly to storage, then confirmed by the server.</p>
          {progress !== null && <div role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label="Upload progress" className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full origin-left bg-[#ced14e] transition-transform duration-200" style={{ transform: `scaleX(${progress / 100})` }} /></div>}
          {uploadError && <div className="mt-3"><PushErrorPanel title="Upload failed. The existing media was kept." detail={uploadError} onDismiss={() => setUploadError('')} testId="error-push-upload" /></div>}
        </fieldset>

        <fieldset className="rounded-xl border border-border p-4">
          <legend className="px-1 text-xs font-bold">Timing</legend>
          <div className="flex flex-wrap gap-2">
            {(['draft', 'scheduled'] as const).map((s) => <label key={s} className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${form.status === s ? 'border-primary bg-primary/[.06]' : 'border-border'}`}><input type="radio" name="push-status" checked={form.status === s} onChange={() => set('status', s)} data-testid={`radio-push-${s}`} />{s === 'draft' ? 'Keep as draft' : 'Schedule for later'}</label>)}
          </div>
          {form.status === 'scheduled' && <label className="mt-3 block text-xs font-semibold text-muted-foreground"><span className="inline-flex items-center gap-1.5"><CalendarClock className="h-3.5 w-3.5" />Send at, in {localTimeZone}</span>
            <input type="datetime-local" className="blog-input mt-1.5 max-w-xs" value={form.scheduledLocal} onChange={(e) => set('scheduledLocal', e.target.value)} data-testid="input-push-scheduled" />
            {form.scheduledLocal && !Number.isNaN(new Date(form.scheduledLocal).getTime()) && <span className="mt-1 block font-mono text-[10px] font-normal">= {new Date(form.scheduledLocal).toISOString().replace('.000Z', 'Z')} UTC</span>}
          </label>}
        </fieldset>

        {fieldError && <p role="alert" className="text-xs font-semibold text-destructive" data-testid="text-push-field-error">{fieldError}</p>}
        <div className="flex flex-wrap items-center gap-2 border-t border-border/70 pt-4">
          <button type="submit" disabled={busy || (!!id && !dirty)} className="blog-btn-primary" data-testid="button-push-save"><Save className="h-4 w-4" />{createN.isPending || updateN.isPending ? 'Saving…' : !id ? 'Save draft' : 'Save changes'}</button>
          {dirty && id && <button type="button" onClick={() => { setForm(baseline); setPreview(server?.mediaPreviewUrl ?? null); setFieldError(''); }} className="blog-btn">Discard changes</button>}
          <span className="text-[10px] text-muted-foreground" data-testid="text-save-hint">{form.status === 'scheduled' ? 'Saving a schedule does not send now, but enables automatic delivery at the scheduled time.' : 'Saving a draft never sends.'}</span>
          <span className="ml-auto" />
          <button type="button" onClick={() => setConfirm('send')} disabled={!!sendDisabledReason || busy} title={sendDisabledReason ?? undefined} className="blog-btn blog-btn-signal" data-testid="button-push-send"><Send className="h-4 w-4" />Send now</button>
        </div>
        {sendDisabledReason && id && <p className="text-[11px] text-muted-foreground" data-testid="text-send-blocked">{sendDisabledReason}</p>}
      </form>}

      {id && <div className="flex flex-wrap items-center gap-2 border-t border-border/70 pt-4">
        {status === 'scheduled' && !isArchived && <button type="button" onClick={() => setConfirm('cancel')} disabled={busy || cancelN.isPending} className="blog-btn border-amber-300 text-amber-900 hover:!bg-amber-50" data-testid="button-push-cancel-schedule"><Ban className="h-3.5 w-3.5" />Cancel schedule</button>}
        {!isArchived && status !== 'sending' && status !== 'queued' && status !== 'scheduled' && <button type="button" onClick={doArchive} disabled={busy || archiveN.isPending} className="blog-btn" data-testid="button-push-archive"><Archive className="h-3.5 w-3.5" />Archive</button>}
        {isArchived && <button type="button" onClick={doRestore} disabled={busy || restoreN.isPending} className="blog-btn" data-testid="button-push-restore"><RotateCcw className="h-3.5 w-3.5" />Restore</button>}
        <button type="button" onClick={() => setConfirm('delete')} disabled={busy || deleteN.isPending} className="blog-btn border-rose-200 text-rose-800 hover:!bg-rose-50" data-testid="button-push-delete"><Trash2 className="h-3.5 w-3.5" />Delete notification</button>
      </div>}
    </div>

    <aside className="border-t border-border/70 bg-[#17302f]/[.03] p-5 xl:border-l xl:border-t-0">
      <p className="font-mono text-[9px] uppercase tracking-[.15em] text-primary">Approximate preview</p>
      <p className="mb-3 mt-1 text-[10px] text-muted-foreground">Each browser and OS renders notifications differently. Some ignore large images.</p>
      <PushPreview title={form.title} message={form.message} destinationUrl={form.destinationUrl} categoryName={selectedCategoryName} mediaKind={form.mediaKind} mediaUrl={form.mediaId ? preview : null} />
    </aside>

    <ConfirmDialog open={confirm === 'send'} title="Send to eligible devices now?" tone="signal" confirmLabel="Yes, queue send" pending={sendN.isPending} onConfirm={doSend} onCancel={() => setConfirm(null)} testId="dialog-push-send">
      <p>Audience: <strong className="text-foreground">{audienceLabel(form.audienceType)}</strong>{audienceEstimate.data ? ` (${nf(audienceEstimate.data.eligibleSubscriptions)} active subscriptions)` : ''}.</p>
      <p>Once providers accept a request it <strong className="text-foreground">cannot be recalled</strong>. Sending queues work for push providers; it is not confirmed delivery to any device or person.</p>
      <p className="rounded-lg bg-muted p-2 font-semibold text-foreground">{form.title}</p>
    </ConfirmDialog>
    <ConfirmDialog open={confirm === 'cancel'} title="Cancel scheduled notification?" confirmLabel="Cancel schedule" pending={cancelN.isPending} onConfirm={doCancelSchedule} onCancel={() => setConfirm(null)} testId="dialog-push-cancel">
      <p>This scheduled notification will be marked <strong className="text-foreground">Cancelled</strong> and will not be dispatched automatically.</p>
    </ConfirmDialog>
    <ConfirmDialog open={confirm === 'delete'} title="Delete this notification?" confirmLabel="Delete" pending={deleteN.isPending} onConfirm={doDelete} onCancel={() => setConfirm(null)} testId="dialog-push-delete">
      <p>Any pending deliveries or a future schedule will be canceled. Historical delivery logs remain protected in the database.</p>
      <p>Requests already processing may finish. Requests accepted by push providers <strong className="text-foreground">cannot be recalled</strong>; devices may still show them.</p>
    </ConfirmDialog>
  </div>;
}
