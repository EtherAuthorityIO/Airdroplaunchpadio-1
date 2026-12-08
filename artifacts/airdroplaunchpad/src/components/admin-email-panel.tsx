import { type FormEvent, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { getGetAdminEmailSettingsQueryKey, getGetAdminEmailStatusQueryKey, getListAdminEmailCampaignsQueryKey, getListAdminEmailRecipientsQueryKey, getListMyNotificationsQueryKey, useCreateAdminEmailCampaign, useGetAdminEmailSettings, useGetAdminEmailStatus, useListAdminEmailCampaigns, useListAdminEmailRecipients, useRetryAdminEmailCampaign, useUpdateAdminEmailSettings } from '@workspace/api-client-react';
import { AlertTriangle, Check, ChevronLeft, ChevronRight, CircleAlert, Mail, RotateCcw, Save, Search, Send, ShieldCheck, Users } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import AdminActivityFeed from '@/components/admin-activity-feed';
import { AdminFieldError, AdminGuidance } from '@/components/admin-guidance';

const formatDate = (value: string | null) => value ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : '—';
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function AdminEmailPanel({ showActivityFeed = true }: { showActivityFeed?: boolean } = {}) {
  const client = useQueryClient();
  const status = useGetAdminEmailStatus();
  const settings = useGetAdminEmailSettings();
  const campaigns = useListAdminEmailCampaigns({ query: { refetchInterval: 3000 } });
  const saveSettings = useUpdateAdminEmailSettings();
  const createCampaign = useCreateAdminEmailCampaign();
  const retryCampaign = useRetryAdminEmailCampaign();
  const [senderName, setSenderName] = useState('');
  const [senderEmail, setSenderEmail] = useState('');
  const [replyToEmail, setReplyToEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [category, setCategory] = useState<'service' | 'marketing'>('service');
  const [audience, setAudience] = useState<'all_registered' | 'subscribed'>('all_registered');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all_registered' | 'subscribed'>('all_registered');
  const [page, setPage] = useState(1);
  const [feedback, setFeedback] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{ senderName?: string; senderEmail?: string; replyTo?: string; subject?: string; body?: string }>({});
  const recipientsQuery = useListAdminEmailRecipients({ search: search.trim() || undefined, audience: filter, page, pageSize: 8 });

  useEffect(() => {
    if (settings.data) {
      setSenderName(settings.data.senderName ?? '');
      setSenderEmail(settings.data.senderEmail ?? '');
      setReplyToEmail(settings.data.replyToEmail ?? '');
    }
  }, [settings.data]);

  const senderValid = !!status.data?.authenticated && !!settings.data?.configured;
  const senderInvalid = status.data?.connection === 'invalid' || (!!status.data && !status.data.authenticated);
  const emailValid = emailPattern.test(senderEmail) && (!replyToEmail || emailPattern.test(replyToEmail));

  const refreshRecipientLists = () => client.invalidateQueries({ queryKey: getListAdminEmailRecipientsQueryKey() });
  const submitSettings = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFeedback('');
    const nextErrors = {
      ...(!senderName.trim() ? { senderName: 'Enter the sender name.' } : {}),
      ...(!emailPattern.test(senderEmail) ? { senderEmail: 'The configured sender address must be a valid email.' } : {}),
      ...(replyToEmail && !emailPattern.test(replyToEmail) ? { replyTo: 'Enter a valid reply-to email or leave it empty.' } : {}),
    };
    setFieldErrors((current) => ({ ...current, senderName: nextErrors.senderName, senderEmail: nextErrors.senderEmail, replyTo: nextErrors.replyTo }));
    if (!emailValid || Object.values(nextErrors).some(Boolean)) { setFeedback('Review the highlighted sender fields before saving.'); return; }
    saveSettings.mutate({ data: { senderName: senderName.trim(), senderEmail: senderEmail.trim(), replyToEmail: replyToEmail.trim() || null } }, {
      onSuccess: async () => {
        await Promise.all([
          client.invalidateQueries({ queryKey: getGetAdminEmailSettingsQueryKey() }),
          client.invalidateQueries({ queryKey: getGetAdminEmailStatusQueryKey() }),
          refreshRecipientLists(),
        ]);
        setFeedback('Sender settings saved. Delivery status is reported by the provider; no messages are sent by saving.');
      },
      onError: () => setFeedback('Sender settings could not be saved. Check the addresses and try again.'),
    });
  };

  const submitCampaign = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFeedback('');
    const nextErrors = {
      ...(!subject.trim() ? { subject: 'Enter an email subject.' } : {}),
      ...(!body.trim() ? { body: 'Enter the message content.' } : {}),
    };
    setFieldErrors((current) => ({ ...current, subject: nextErrors.subject, body: nextErrors.body }));
    if (Object.values(nextErrors).some(Boolean)) { setFeedback('Review the highlighted campaign fields before submitting.'); return; }
    if (!senderValid) { setFeedback('Sending is paused until the sender is configured and verified.'); return; }
    if (category === 'marketing' && audience !== 'subscribed') { setFeedback('Marketing messages can only go to subscribed recipients.'); return; }
    createCampaign.mutate({ data: { subject: subject.trim(), body: body.trim(), category, audience } }, {
      onSuccess: async (result) => {
        await Promise.all([
          client.invalidateQueries({ queryKey: getListAdminEmailCampaignsQueryKey() }),
          refreshRecipientLists(),
          client.invalidateQueries({ queryKey: getListMyNotificationsQueryKey() }),
        ]);
        setFeedback(`Campaign queued for ${result.recipientCount} recipients. Delivery status will update after the provider confirms it.`);
        setSubject('');
        setBody('');
      },
      onError: () => setFeedback('Campaign could not be created. No delivery is assumed; review the sender status and try again.'),
    });
  };

  const retry = (id: string) => {
    setFeedback('');
    retryCampaign.mutate({ campaignId: id }, {
      onSuccess: async (result) => {
        await Promise.all([client.invalidateQueries({ queryKey: getListAdminEmailCampaignsQueryKey() }), refreshRecipientLists(), client.invalidateQueries({ queryKey: getListMyNotificationsQueryKey() })]);
        setFeedback(`Retry queued with status ${result.status}. Delivery counts will update after provider confirmation.`);
      },
      onError: () => setFeedback('Retry failed. The campaign remains in its last confirmed state.'),
    });
  };

  const changeFilter = (value: 'all_registered' | 'subscribed') => { setFilter(value); setPage(1); };

  return (
    <div className="mt-8 space-y-6" data-testid="section-admin-email">
      <AdminGuidance
        purpose="Check provider readiness, maintain sender details, inspect verified recipients, and queue service or opted-in marketing email campaigns."
        scope="Sender settings affect future email campaigns; recipient filters are read-only; creating a campaign queues it for the selected eligible audience."
        confirm="Save sender settings to persist them without sending mail. For a message, choose its category and audience, complete the fields, then Create campaign; the returned queue status is shown."
      />
      <section className="rounded-2xl border border-card-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border/80 p-5 sm:p-6">
          <div className="flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-primary/10 text-primary"><Mail className="h-5 w-5" /></span><div><p className="font-mono text-[10px] uppercase tracking-[.16em] text-muted-foreground">Delivery control</p><h2 className="font-display mt-1 text-xl font-bold">Email sender</h2></div></div>
          {status.data && <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold ${senderValid ? 'bg-emerald-50 text-emerald-800' : senderInvalid ? 'bg-rose-50 text-rose-800' : 'bg-amber-50 text-amber-900'}`}><span className={`h-1.5 w-1.5 rounded-full ${senderValid ? 'bg-emerald-600' : senderInvalid ? 'bg-rose-600' : 'bg-amber-600'}`} />{status.data.connection.replace('_', ' ')}</span>}
        </div>
        {status.isLoading || settings.isLoading ? <div className="grid gap-5 p-6 sm:grid-cols-2" role="status"><div className="skeleton h-24 rounded-xl" /><div className="skeleton h-24 rounded-xl" /></div> :
          status.isError || settings.isError ? <div className="flex items-center justify-between gap-3 p-6 text-sm text-destructive"><span>Sender configuration could not be checked.</span><button onClick={() => { status.refetch(); settings.refetch(); }} className="font-semibold underline">Retry check</button></div> :
          <div className="grid gap-6 p-5 lg:grid-cols-[.9fr_1.1fr] lg:p-6">
            <div className={`rounded-xl border p-4 ${senderInvalid ? 'border-rose-200 bg-rose-50/60' : 'border-border bg-background/70'}`}>
              <div className="flex items-center gap-2 text-sm font-semibold">{senderInvalid ? <CircleAlert className="h-4 w-4 text-rose-700" /> : <ShieldCheck className="h-4 w-4 text-primary" />}{senderInvalid ? 'SMTP unavailable — delivery blocked' : senderValid ? 'SMTP authenticated' : 'Sender not ready'}</div>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">{status.data?.message}</p>
              <dl className="mt-4 space-y-2 border-t border-border/70 pt-3 text-xs"><div className="flex justify-between gap-2"><dt className="text-muted-foreground">Provider</dt><dd>Hostinger SMTP · TLS 465</dd></div><div className="flex justify-between gap-2"><dt className="text-muted-foreground">Sender domain</dt><dd className="font-mono">{status.data?.senderDomain ?? 'Not reported'}</dd></div><div className="flex justify-between gap-2"><dt className="text-muted-foreground">SMTP authentication</dt><dd className="font-semibold">{status.data?.authenticated ? 'Accepted' : 'Not confirmed'}</dd></div></dl>
              <p className="mt-3 text-xs leading-5 text-muted-foreground">SMTP acceptance is not proof of inbox delivery. Registration pre-checks, wallet verification and application messages use Hostinger. Sign-in, password recovery and Clerk-managed verification remain with Clerk.</p>
              <p className="mt-3 text-[11px] leading-5 text-muted-foreground">Authentication and verification links remain managed separately by Replit Clerk.</p>
            </div>
            <form onSubmit={submitSettings} className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                 <label className="text-xs font-semibold text-muted-foreground">Sender name<Input data-testid="input-sender-name" className="mt-1.5 bg-background text-sm font-normal text-foreground" maxLength={80} value={senderName} onInvalid={() => setFieldErrors((current) => ({ ...current, senderName: 'Enter the sender name.' }))} onChange={(e) => { setSenderName(e.target.value); setFieldErrors((current) => ({ ...current, senderName: undefined })); }} aria-invalid={!!fieldErrors.senderName} aria-describedby={fieldErrors.senderName ? 'sender-name-error' : undefined} required />{fieldErrors.senderName && <AdminFieldError id="sender-name-error">{fieldErrors.senderName}</AdminFieldError>}</label>
                 <label className="text-xs font-semibold text-muted-foreground">SMTP mailbox<Input data-testid="input-sender-email" className="mt-1.5 bg-background text-sm font-normal text-foreground" type="email" maxLength={254} value={senderEmail} readOnly required aria-invalid={!!fieldErrors.senderEmail} aria-describedby={fieldErrors.senderEmail ? 'sender-email-error' : undefined} />{fieldErrors.senderEmail && <AdminFieldError id="sender-email-error">{fieldErrors.senderEmail}</AdminFieldError>}<span className="mt-1 block font-normal">Managed through server configuration; passwords never appear here.</span></label>
                 <label className="text-xs font-semibold text-muted-foreground sm:col-span-2">Reply-to address <span className="font-normal">(optional)</span><Input data-testid="input-reply-to" className="mt-1.5 bg-background text-sm font-normal text-foreground" type="email" maxLength={254} value={replyToEmail} onInvalid={() => setFieldErrors((current) => ({ ...current, replyTo: 'Enter a valid reply-to email or leave it empty.' }))} onChange={(e) => { setReplyToEmail(e.target.value); setFieldErrors((current) => ({ ...current, replyTo: undefined })); }} aria-invalid={!!fieldErrors.replyTo} aria-describedby={fieldErrors.replyTo ? 'reply-to-error' : undefined} />{fieldErrors.replyTo && <AdminFieldError id="reply-to-error">{fieldErrors.replyTo}</AdminFieldError>}</label>
              </div>
              <button type="submit" disabled={saveSettings.isPending || !emailValid} data-testid="button-save-sender" className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border bg-secondary px-4 text-sm font-semibold text-secondary-foreground transition-colors hover:bg-secondary/70 disabled:opacity-50"><Save className="h-4 w-4" />{saveSettings.isPending ? 'Saving…' : 'Save sender settings'}</button>
            </form>
          </div>}
      </section>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.15fr)_minmax(340px,.85fr)]">
        <section className="rounded-2xl border border-card-border bg-card">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/80 p-5 sm:p-6"><div className="flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-secondary text-secondary-foreground"><Users className="h-5 w-5" /></span><div><p className="font-mono text-[10px] uppercase tracking-[.16em] text-muted-foreground">Registry</p><h2 className="font-display mt-1 text-xl font-bold">Verified recipients</h2></div></div><span className="font-mono text-xs text-muted-foreground">{recipientsQuery.data ? `${recipientsQuery.data.total} total` : '—'}</span></div>
          <div className="flex flex-col gap-3 border-b border-border/70 p-4 sm:flex-row"><label className="relative flex-1"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><Input aria-label="Search recipients" data-testid="input-recipient-search" className="pl-9" placeholder="Search verified email" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} /></label><select aria-label="Recipient audience" data-testid="select-recipient-filter" className="h-9 rounded-md border border-input bg-background px-3 text-sm" value={filter} onChange={(e) => changeFilter(e.target.value as typeof filter)}><option value="all_registered">All verified</option><option value="subscribed">Subscribed</option></select></div>
          {recipientsQuery.isLoading ? <div role="status" className="space-y-3 p-5">{[1,2,3].map((n) => <div key={n} className="skeleton h-12 rounded-lg" />)}</div> :
            recipientsQuery.isError ? <div className="p-8 text-center text-sm text-destructive">Recipient registry failed to load. <button className="font-semibold underline" onClick={() => recipientsQuery.refetch()}>Retry</button></div> :
             !recipientsQuery.data?.items.length ? <div className="p-9 text-center"><Users className="mx-auto h-7 w-7 text-muted-foreground/60" /><p className="mt-3 text-sm font-semibold">No matching recipients</p><p className="mt-1 text-xs text-muted-foreground">Only verified accounts and confirmed newsletter subscribers are eligible.</p></div> :
             <div className="divide-y divide-border/70">{recipientsQuery.data.items.map((recipient) => <div key={recipient.newsletterSubscriberId ?? recipient.clerkUserId ?? recipient.email} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3.5 sm:px-5" data-testid={`row-recipient-${recipient.newsletterSubscriberId ?? recipient.clerkUserId ?? recipient.email}`}><div className="min-w-0"><p className="break-all text-sm font-medium">{recipient.email}</p><p className="mt-1 text-[10px] text-muted-foreground">{recipient.source === 'newsletter' ? 'Newsletter confirmed' : 'Account verified'} {formatDate(recipient.emailVerifiedAt)} · {recipient.registeredAt ? `Joined ${formatDate(recipient.registeredAt)}` : 'No platform account'}</p></div><span className={`rounded-full px-2.5 py-1 font-mono text-[9px] uppercase tracking-wide ${recipient.marketingSubscribed ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'}`}>{recipient.marketingSubscribed ? 'Subscribed' : 'Service only'}</span></div>)}</div>}
          {recipientsQuery.data && <div className="flex items-center justify-between border-t border-border/70 px-4 py-3 text-xs"><span className="text-muted-foreground">Page {recipientsQuery.data.page} of {Math.max(1, Math.ceil(recipientsQuery.data.total / recipientsQuery.data.pageSize))}</span><div className="flex gap-2"><button type="button" disabled={page <= 1} onClick={() => setPage((v) => Math.max(1, v - 1))} aria-label="Previous page" data-testid="button-recipient-previous" className="grid h-8 w-8 place-items-center rounded-md border border-border disabled:opacity-40"><ChevronLeft className="h-4 w-4" /></button><button type="button" disabled={page >= Math.ceil(recipientsQuery.data.total / recipientsQuery.data.pageSize)} onClick={() => setPage((v) => v + 1)} aria-label="Next page" data-testid="button-recipient-next" className="grid h-8 w-8 place-items-center rounded-md border border-border disabled:opacity-40"><ChevronRight className="h-4 w-4" /></button></div></div>}
        </section>

        <div className="space-y-6">
          <section className="rounded-2xl border border-card-border bg-card">
            <div className="border-b border-border/80 p-5 sm:p-6"><p className="font-mono text-[10px] uppercase tracking-[.16em] text-muted-foreground">Compose</p><h2 className="font-display mt-1 text-xl font-bold">New notice</h2><p className="mt-1 text-xs text-muted-foreground">Service notices or opted-in project updates.</p></div>
            <form onSubmit={submitCampaign} className="space-y-4 p-5 sm:p-6">
              {!senderValid && <div role="alert" className={`flex gap-2 rounded-lg border p-3 text-xs leading-5 ${senderInvalid ? 'border-rose-200 bg-rose-50 text-rose-900' : 'border-amber-200 bg-amber-50 text-amber-900'}`}><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{senderInvalid ? 'This sender is invalid or unverified. Sending is disabled until provider verification succeeds.' : 'Sender readiness is not confirmed. Campaign sending is paused.'}</div>}
              <div className="grid grid-cols-2 gap-2"><button type="button" onClick={() => { setCategory('service'); if (audience === 'subscribed') setAudience('all_registered'); }} aria-pressed={category === 'service'} className={`rounded-lg border p-2.5 text-left text-xs font-semibold ${category === 'service' ? 'border-primary/50 bg-primary/5 text-primary' : 'border-border text-muted-foreground'}`}>Service notice<span className="mt-1 block text-[10px] font-normal">Essential account updates</span></button><button type="button" onClick={() => { setCategory('marketing'); setAudience('subscribed'); }} aria-pressed={category === 'marketing'} className={`rounded-lg border p-2.5 text-left text-xs font-semibold ${category === 'marketing' ? 'border-primary/50 bg-primary/5 text-primary' : 'border-border text-muted-foreground'}`}>Marketing<span className="mt-1 block text-[10px] font-normal">Subscribers only</span></button></div>
              <label className="block text-xs font-semibold text-muted-foreground">Audience<select data-testid="select-campaign-audience" className="mt-1.5 h-10 w-full rounded-md border border-input bg-background px-3 text-sm font-normal text-foreground" value={audience} onChange={(e) => setAudience(e.target.value as typeof audience)}><option value="all_registered" disabled={category === 'marketing'}>All verified accounts</option><option value="subscribed">Marketing subscribers</option></select></label>
               <label className="block text-xs font-semibold text-muted-foreground">Subject<Input data-testid="input-campaign-subject" className="mt-1.5 bg-background text-sm font-normal text-foreground" maxLength={180} value={subject} onInvalid={() => setFieldErrors((current) => ({ ...current, subject: 'Enter an email subject.' }))} onChange={(e) => { setSubject(e.target.value); setFieldErrors((current) => ({ ...current, subject: undefined })); }} aria-invalid={!!fieldErrors.subject} aria-describedby={fieldErrors.subject ? 'campaign-subject-error' : undefined} required />{fieldErrors.subject && <AdminFieldError id="campaign-subject-error">{fieldErrors.subject}</AdminFieldError>}</label>
               <label className="block text-xs font-semibold text-muted-foreground">Message<Textarea data-testid="input-campaign-body" className="mt-1.5 min-h-32 bg-background text-sm font-normal text-foreground" maxLength={8000} value={body} onInvalid={() => setFieldErrors((current) => ({ ...current, body: 'Enter the message content.' }))} onChange={(e) => { setBody(e.target.value); setFieldErrors((current) => ({ ...current, body: undefined })); }} aria-invalid={!!fieldErrors.body} aria-describedby={fieldErrors.body ? 'campaign-body-error' : undefined} required />{fieldErrors.body && <AdminFieldError id="campaign-body-error">{fieldErrors.body}</AdminFieldError>}</label>
              <button type="submit" disabled={!senderValid || !subject.trim() || !body.trim() || createCampaign.isPending || (category === 'marketing' && audience !== 'subscribed')} data-testid="button-send-campaign" className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"><Send className="h-4 w-4" />{createCampaign.isPending ? 'Submitting campaign…' : 'Create campaign'}</button>
              <p className="text-[10px] leading-4 text-muted-foreground">Submission records actual API delivery state. No delivery is claimed until the response confirms it.</p>
            </form>
          </section>

          <section className="rounded-2xl border border-card-border bg-card">
            <div className="flex items-center justify-between gap-3 border-b border-border/80 p-5"><div><p className="font-mono text-[10px] uppercase tracking-[.16em] text-muted-foreground">History</p><h2 className="font-display mt-1 text-lg font-bold">Recent campaigns</h2></div>{campaigns.data && <span className="font-mono text-xs text-muted-foreground">{campaigns.data.items.length} records</span>}</div>
            {campaigns.isLoading ? <div role="status" className="space-y-3 p-5"><div className="skeleton h-12 rounded-lg" /><div className="skeleton h-12 rounded-lg" /></div> :
              campaigns.isError ? <div className="p-5 text-sm text-destructive">Campaign history is unavailable. <button className="font-semibold underline" onClick={() => campaigns.refetch()}>Retry</button></div> :
              !campaigns.data?.items.length ? <p className="px-5 py-8 text-center text-sm text-muted-foreground">No campaigns have been recorded.</p> :
              <div className="divide-y divide-border/70">{campaigns.data.items.map((item) => <article key={item.id} className="p-4" data-testid={`campaign-${item.id}`}><div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="truncate text-sm font-semibold">{item.subject}</p><p className="mt-1 text-[10px] text-muted-foreground">{item.category} · {item.audience === 'all_registered' ? 'All verified' : 'Subscribers'} · {formatDate(item.createdAt)}</p></div><span className={`shrink-0 rounded-full px-2 py-1 font-mono text-[9px] uppercase ${item.status === 'sent' ? 'bg-emerald-50 text-emerald-800' : item.status === 'failed' || item.status === 'partial' ? 'bg-amber-50 text-amber-900' : 'bg-secondary text-secondary-foreground'}`}>{item.status}</span></div><div className="mt-3 flex items-center justify-between gap-3"><p className="font-mono text-[10px] text-muted-foreground">{item.sentCount}/{item.recipientCount} sent · {item.failedCount} failed</p>{item.failedCount > 0 && <button type="button" onClick={() => retry(item.id)} disabled={retryCampaign.isPending || !senderValid} data-testid={`button-retry-campaign-${item.id}`} className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1.5 text-[10px] font-semibold hover:bg-secondary disabled:opacity-40"><RotateCcw className="h-3 w-3" />Retry failed</button>}</div></article>)}</div>}
          </section>
        </div>
      </div>
      {showActivityFeed && <AdminActivityFeed />}
      {feedback && <div role="status" data-testid="status-email-feedback" className={`fixed bottom-5 left-1/2 z-50 flex w-[min(92vw,600px)] -translate-x-1/2 items-start gap-2 rounded-xl border bg-card px-4 py-3 text-sm shadow-lg ${feedback.includes('could not') || feedback.includes('failed') || feedback.includes('paused') || feedback.includes('valid') ? 'border-amber-300 text-amber-900' : 'border-primary/25 text-foreground'}`}><Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />{feedback}<button className="ml-auto text-muted-foreground" aria-label="Dismiss notice" onClick={() => setFeedback('')}>×</button></div>}
    </div>
  );
}
