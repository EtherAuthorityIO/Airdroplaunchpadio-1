import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/lib/app-auth';
import { useQueryClient } from '@tanstack/react-query';
import { Copy, FileImage, RefreshCw, ShieldAlert, Trash2 } from 'lucide-react';
import {
  getGetAdminSafetyReportQueryKey, getListAdminSafetyReportsQueryKey, useListAdminSafetyReports,
  useGetAdminSafetyReport, useUpdateAdminSafetyReportStatus, useAddAdminSafetyReportNote, useDeleteAdminSafetyReport,
} from '@workspace/api-client-react';
import type { SafetyReportStatus } from '@workspace/api-client-react';
import { safeErrorDetails } from '@/lib/error-feedback';
import { AdminGuidance } from '@/components/admin-guidance';

const statuses: SafetyReportStatus[] = ['submitted', 'under_review', 'resolved', 'rejected'];
const field = 'blog-input';
const button = 'blog-btn';
const primary = 'blog-btn-primary';
const label = (value: string) => value.replaceAll('_', ' ');
const date = (value: string) => new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));

export default function AdminSafetyReports() {
  const client = useQueryClient();
  const [filter, setFilter] = useState<SafetyReportStatus | ''>('');
  const [selectedId, setSelectedId] = useState('');
  const [note, setNote] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [confirmation, setConfirmation] = useState('');
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const [evidenceUrl, setEvidenceUrl] = useState('');
  const [evidenceError, setEvidenceError] = useState('');
  const [evidenceRetry, setEvidenceRetry] = useState(0);
  const [copied, setCopied] = useState(false);
  const [evidenceCopied, setEvidenceCopied] = useState(false);
  const { getToken } = useAuth();
  const params = useMemo(() => ({ status: filter || undefined }), [filter]);
  const queue = useListAdminSafetyReports(params, { query: { queryKey: getListAdminSafetyReportsQueryKey(params), refetchInterval: 30_000, refetchOnWindowFocus: true } });
  const detail = useGetAdminSafetyReport(selectedId, { query: { queryKey: getGetAdminSafetyReportQueryKey(selectedId), enabled: !!selectedId } });
  const updateStatus = useUpdateAdminSafetyReportStatus();
  const addNote = useAddAdminSafetyReportNote();
  const deleteReport = useDeleteAdminSafetyReport();
  const report = detail.data;
  const busy = updateStatus.isPending || addNote.isPending || deleteReport.isPending;
  useEffect(() => {
    const evidence = report?.evidence;
    if (!evidence || !report) {
      setEvidenceUrl('');
      setEvidenceError('');
      return;
    }
    const controller = new AbortController();
    let objectUrl = '';
    setEvidenceUrl('');
    setEvidenceError('');
    void (async () => {
      try {
        const token = await getToken();
        const response = await fetch(`/api/admin/safety-reports/${encodeURIComponent(report.id)}/evidence/${encodeURIComponent(evidence.uploadId)}`, {
          credentials: 'include',
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`Private evidence request failed with status ${response.status}.`);
        const image = await response.blob();
        if (image.type !== 'image/webp' || !image.size) throw new Error('The private evidence response was not a valid image.');
        objectUrl = URL.createObjectURL(image);
        if (controller.signal.aborted) URL.revokeObjectURL(objectUrl);
        else setEvidenceUrl(objectUrl);
      } catch (cause) {
        if (!controller.signal.aborted) setEvidenceError(safeErrorDetails(cause));
      }
    })();
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [evidenceRetry, getToken, report?.id, report?.evidence?.uploadId]);
  const refresh = async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: getListAdminSafetyReportsQueryKey() }),
      ...(selectedId ? [client.invalidateQueries({ queryKey: getGetAdminSafetyReportQueryKey(selectedId) })] : []),
    ]);
  };
  const fail = (message: string, cause: unknown) => { setFeedback(message); setError(safeErrorDetails(cause)); };
  const copyError = async () => {
    try { await navigator.clipboard.writeText(error); setCopied(true); window.setTimeout(() => setCopied(false), 1500); }
    catch { setFeedback('Clipboard unavailable. Select the error details and copy them manually.'); }
  };
  const copyEvidenceError = async () => {
    try { await navigator.clipboard.writeText(evidenceError); setEvidenceCopied(true); window.setTimeout(() => setEvidenceCopied(false), 1500); }
    catch { setEvidenceError(`${evidenceError}\nClipboard unavailable. Select the error details and copy them manually.`); }
  };
  const changeStatus = async (status: SafetyReportStatus) => {
    if (!report || status === report.status) return;
    setError(''); setFeedback('Updating report status…');
    try {
      await updateStatus.mutateAsync({ reportId: report.id, data: { status, expectedVersion: report.version } });
      await refresh(); setFeedback(`Report status changed to ${label(status)}.`);
    } catch (cause) { fail('Report status could not be updated.', cause); }
  };
  const submitNote = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!report || !note.trim()) return;
    setError(''); setFeedback('Adding internal note…');
    try {
      await addNote.mutateAsync({ reportId: report.id, data: { body: note.trim() } });
      setNote(''); await refresh(); setFeedback('Internal note added.');
    } catch (cause) { fail('Internal note could not be added.', cause); }
  };
  const removeReport = async () => {
    if (!report || confirmation !== report.reference) return;
    setError(''); setFeedback('Deleting report and private evidence…');
    try {
      await deleteReport.mutateAsync({ reportId: report.id, data: { expectedVersion: report.version, confirmationReference: confirmation } });
      await client.invalidateQueries({ queryKey: getListAdminSafetyReportsQueryKey() });
      setSelectedId(''); setDeleteOpen(false); setConfirmation(''); setFeedback('Report deleted.');
    } catch (cause) { fail('Report could not be deleted.', cause); }
  };

  return <section className="mt-6 space-y-5" data-testid="section-admin-safety-reports">
    <header className="overflow-hidden rounded-2xl bg-[#173f45] text-[#f3f4e8]"><div className="grid-field relative flex flex-wrap items-end justify-between gap-5 p-6 sm:p-8"><div><p className="font-mono text-[10px] uppercase tracking-[.18em] text-[#b2d3c9]">Airdrop Launchpad / private review</p><h2 className="font-display mt-2 text-3xl font-bold">Safety reports</h2><p className="mt-2 max-w-2xl text-sm leading-6 text-[#d1e1d9]">Review reports and private evidence. Submitted URLs are displayed as text only and are never opened automatically.</p></div><span className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 font-mono text-[10px] text-[#d1e1d9]"><ShieldAlert className="h-4 w-4" />Admin-only queue</span></div></header>
     <AdminGuidance
       purpose="Triage private safety reports, inspect attached evidence, record internal notes, and update review status."
       scope="Report statuses and notes are internal review data; deleting a report also removes its private evidence."
       confirm="Select a report, make a status or note update, and wait for the confirmed result. Permanent deletion requires entering the exact reference shown."
     />
     {feedback && <div role={error ? 'alert' : 'status'} aria-live="polite" className={`rounded-xl border p-4 ${error ? 'border-destructive/25 bg-destructive/[.04]' : 'border-primary/20 bg-primary/[.04]'}`} data-testid="status-admin-safety-reports"><div className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm font-semibold">{feedback}</p>{error && <button type="button" onClick={() => void copyError()} className={button}><Copy className="h-3.5 w-3.5" />{copied ? 'Copied' : 'Copy details'}</button>}</div>{error && <pre className="mt-3 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-background p-3 font-mono text-[11px] leading-5">{error}</pre>}</div>}
    <div className="grid gap-5 xl:grid-cols-[minmax(320px,.8fr)_minmax(0,1.2fr)]">
      <section className="overflow-hidden rounded-2xl border border-card-border bg-card shadow-sm" aria-labelledby="safety-report-queue-title">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border/70 p-5"><div><p className="font-mono text-[9px] uppercase tracking-[.15em] text-primary">Review queue</p><h3 id="safety-report-queue-title" className="font-display mt-1 text-xl font-bold">Reports</h3><p className="mt-1 text-xs text-muted-foreground">{queue.data ? `${queue.data.total} report${queue.data.total === 1 ? '' : 's'}` : 'Private submissions'}</p></div><button type="button" onClick={() => void queue.refetch()} disabled={queue.isFetching} aria-label="Refresh report queue" className="blog-btn !min-h-9 !px-2"><RefreshCw className={`h-4 w-4 ${queue.isFetching ? 'animate-spin' : ''}`} /></button></div>
        <div className="border-b border-border/70 p-4"><label className="block space-y-1.5 text-xs font-semibold">Filter by status<select aria-label="Filter reports by status" value={filter} onChange={(event) => setFilter(event.target.value as SafetyReportStatus | '')} className={field} data-testid="select-report-status-filter"><option value="">All statuses</option>{statuses.map((item) => <option key={item} value={item}>{label(item)}</option>)}</select></label></div>
        {queue.isLoading ? <div role="status" aria-label="Loading safety reports" className="space-y-2 p-4"><div className="skeleton h-20 rounded-xl" /><div className="skeleton h-20 rounded-xl" /><div className="skeleton h-20 rounded-xl" /></div>
          : queue.isError ? <div role="alert" className="p-5 text-sm text-destructive" data-testid="status-report-queue-error">Report queue could not load. <button type="button" onClick={() => queue.refetch()} className="font-bold underline">Retry</button><pre className="mt-2 whitespace-pre-wrap break-words font-mono text-[10px]">{safeErrorDetails(queue.error)}</pre></div>
            : !queue.data?.items.length ? <div className="px-5 py-12 text-center" data-testid="empty-admin-safety-reports"><ShieldAlert className="mx-auto h-7 w-7 text-primary/60" /><p className="mt-3 text-sm font-semibold">No reports in this view</p><p className="mt-1 text-xs text-muted-foreground">Change the status filter or check back later.</p></div>
              : <ul className="divide-y divide-border/70">{queue.data.items.map((item) => <li key={item.id}><button type="button" onClick={() => { setSelectedId(item.id); setFeedback(''); setError(''); setDeleteOpen(false); }} aria-pressed={selectedId === item.id} className={`blog-row w-full p-4 text-left ${selectedId === item.id ? 'bg-primary/[.06]' : ''}`} data-testid={`button-select-safety-report-${item.id}`}><div className="flex items-start justify-between gap-3"><span className="min-w-0"><strong className="block truncate text-sm">{item.name}</strong><span className="mt-1 block font-mono text-[10px] text-primary">{item.reference}</span></span><span className="shrink-0 rounded-full bg-muted px-2 py-1 font-mono text-[9px] uppercase">{label(item.status)}</span></div><p className="mt-2 text-xs text-muted-foreground">{label(item.category)} · {date(item.createdAt)}</p><p className="mt-1 truncate text-[10px] text-muted-foreground">{item.reporterEmail ?? 'Reporter email unavailable'}{item.hasEvidence ? ' · Evidence attached' : ''}</p></button></li>)}</ul>}
      </section>
      <section className="min-w-0 rounded-2xl border border-card-border bg-card shadow-sm" aria-labelledby="safety-report-detail-title">
        {!selectedId ? <div className="grid min-h-80 place-items-center p-8 text-center" data-testid="empty-safety-report-detail"><div><ShieldAlert className="mx-auto h-8 w-8 text-primary/60" /><h3 className="font-display mt-3 text-xl font-bold">Select a report</h3><p className="mt-1 max-w-sm text-sm leading-6 text-muted-foreground">Report details, internal notes and private evidence appear here for authorized administrators.</p></div></div>
          : detail.isLoading ? <div role="status" aria-label="Loading report details" className="space-y-3 p-5"><div className="skeleton h-8 rounded-lg" /><div className="skeleton h-32 rounded-xl" /><div className="skeleton h-24 rounded-xl" /></div>
            : detail.isError ? <div role="alert" className="p-6 text-sm text-destructive">Report detail could not load. <button type="button" onClick={() => detail.refetch()} className="underline">Retry</button><pre className="mt-2 whitespace-pre-wrap break-words font-mono text-[10px]">{safeErrorDetails(detail.error)}</pre></div>
              : report && <div className="p-5 sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-4"><div><p className="font-mono text-[9px] uppercase tracking-[.15em] text-primary">Report {report.reference}</p><h3 id="safety-report-detail-title" className="font-display mt-1 text-2xl font-bold">{report.name}</h3><p className="mt-1 text-xs text-muted-foreground">{label(report.category)} · Received {date(report.createdAt)} · Updated {date(report.updatedAt)}</p><p className="mt-1 text-xs text-muted-foreground">Reporter: {report.reporterEmail ?? 'Email unavailable'} · Record version {report.version}</p></div><button type="button" onClick={() => setDeleteOpen(true)} disabled={busy} className="blog-btn text-destructive"><Trash2 className="h-4 w-4" />Delete report</button></div>
                <div className="mt-5 grid gap-4 rounded-xl border border-border bg-background/60 p-4"><div><h4 className="text-xs font-bold">Submitted URL</h4>{report.suspiciousUrl ? <p className="mt-1 break-all font-mono text-xs leading-5 text-muted-foreground" data-testid="text-report-url">{report.suspiciousUrl}</p> : <p className="mt-1 text-xs text-muted-foreground">No URL provided.</p>}<p className="mt-1 text-[10px] text-muted-foreground">Text only. This URL is not a link and has not been fetched.</p></div><div><h4 className="text-xs font-bold">Description</h4><p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6 text-muted-foreground" data-testid="text-report-description">{report.description}</p></div></div>
                <div className="mt-5 flex flex-wrap items-end gap-3"><label className="min-w-[200px] flex-1 space-y-1.5 text-xs font-semibold">Review status<select value={report.status} disabled={busy} onChange={(event) => void changeStatus(event.target.value as SafetyReportStatus)} className={field} data-testid="select-report-status">{statuses.map((item) => <option key={item} value={item}>{label(item)}</option>)}</select></label>{updateStatus.isPending && <span role="status" className="text-xs text-muted-foreground">Saving status…</span>}</div>
                 {report.evidence && <section className="mt-5 rounded-xl border border-border p-4" aria-labelledby="report-evidence-title"><h4 id="report-evidence-title" className="flex items-center gap-2 text-xs font-bold"><FileImage className="h-4 w-4 text-primary" />Private screenshot evidence</h4><p className="mt-1 text-[10px] text-muted-foreground">{report.evidence.contentType} · {(report.evidence.size / 1024).toFixed(0)} KiB · Uploaded {date(report.evidence.uploadedAt)}</p>{evidenceError ? <div role="alert" className="mt-3 rounded-lg border border-destructive/20 p-3 text-xs text-destructive" data-testid="status-private-evidence-error"><p>{evidenceError}</p><div className="mt-2 flex flex-wrap gap-2"><button type="button" onClick={() => setEvidenceRetry((value) => value + 1)} className={button}>Retry evidence</button><button type="button" onClick={() => void copyEvidenceError()} className={button}><Copy className="h-3.5 w-3.5" />{evidenceCopied ? 'Copied' : 'Copy details'}</button></div></div> : evidenceUrl ? <img src={evidenceUrl} alt={`Private evidence submitted with report ${report.reference}`} className="mt-3 max-h-[28rem] max-w-full rounded-lg border border-border object-contain" data-testid="image-private-report-evidence" /> : <div role="status" className="mt-3 skeleton h-40 rounded-lg" aria-label="Loading private evidence" />}</section>}
                <section className="mt-6 border-t border-border/70 pt-5" aria-labelledby="safety-report-notes-title"><div><p className="font-mono text-[9px] uppercase tracking-[.15em] text-primary">Internal only</p><h4 id="safety-report-notes-title" className="font-display text-lg font-bold">Review notes</h4></div>{report.notes.length ? <ol className="mt-3 space-y-2">{report.notes.map((item) => <li key={item.id} className="rounded-xl bg-muted/50 p-3" data-testid={`safety-report-note-${item.id}`}><p className="whitespace-pre-wrap text-sm leading-6">{item.body}</p><p className="mt-2 text-[10px] text-muted-foreground">{item.authorEmail ?? 'Admin'} · {date(item.createdAt)}</p></li>)}</ol> : <p className="mt-3 rounded-lg border border-dashed border-border p-4 text-xs text-muted-foreground">No internal notes yet.</p>}
                  <form onSubmit={submitNote} className="mt-4 space-y-2" data-testid="form-safety-report-note"><label className="block space-y-1.5 text-xs font-semibold">Add private note<textarea required maxLength={4000} rows={3} value={note} onChange={(event) => setNote(event.target.value)} className={field} placeholder="Add context for the review team" /></label><div className="flex items-center justify-between gap-3"><span className="text-[10px] text-muted-foreground">{note.length} / 4,000</span><button type="submit" disabled={busy || !note.trim()} className={primary}>{addNote.isPending ? 'Adding note…' : 'Add internal note'}</button></div></form>
                </section>
                {deleteOpen && <div className="mt-5 rounded-xl border border-destructive/30 bg-destructive/[.035] p-4" role="group" aria-labelledby="confirm-report-delete-title" data-testid="panel-confirm-delete-safety-report"><h4 id="confirm-report-delete-title" className="text-sm font-bold text-destructive">Confirm permanent deletion</h4><p className="mt-1 text-xs leading-5 text-muted-foreground">This removes the report and private evidence. Enter the exact reference <strong className="font-mono">{report.reference}</strong> to continue.</p><label className="mt-3 block space-y-1 text-xs font-semibold">Confirmation reference<input value={confirmation} onChange={(event) => setConfirmation(event.target.value)} className={field} autoComplete="off" data-testid="input-confirm-delete-reference" /></label><div className="mt-3 flex flex-wrap gap-2"><button type="button" onClick={() => void removeReport()} disabled={busy || confirmation !== report.reference} className="blog-btn min-h-10 border-destructive bg-destructive text-destructive-foreground" data-testid="button-confirm-delete-safety-report">{deleteReport.isPending ? 'Deleting…' : 'Permanently delete'}</button><button type="button" onClick={() => { setDeleteOpen(false); setConfirmation(''); }} disabled={busy} className={button}>Cancel</button></div></div>}
              </div>}
      </section>
    </div>
  </section>;
}
