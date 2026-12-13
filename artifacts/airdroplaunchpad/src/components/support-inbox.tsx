import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Check, ChevronRight, Copy, LifeBuoy, MessageSquareText, Send, ShieldCheck } from 'lucide-react';
import {
  getListSupportConversationsQueryKey, getListSupportMessagesQueryKey,
  useCreateSupportConversation, useListSupportConversations, useListSupportMessages,
  usePostSupportMessage, useUpdateSupportConversationStatus,
} from '@workspace/api-client-react';
import type { SupportConversation, SupportConversationInputCategory } from '@workspace/api-client-react';
import QueryErrorNotice from '@/components/query-error-notice';
import { safeErrorDetails } from '@/lib/error-feedback';
import { AdminGuidance } from '@/components/admin-guidance';

const card = 'rounded-2xl border border-card-border bg-card shadow-sm';
const input = 'w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm text-foreground outline-none transition focus-visible:ring-2 focus-visible:ring-ring';
const categoryNames: Record<SupportConversationInputCategory, string> = {
  airdrop: 'Airdrop participation', referral: 'Referral rewards', project: 'Project listing', other: 'Other',
};
const readableDate = (value: string) => new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
const errorText = (error: unknown) => safeErrorDetails(error);

type ProjectSupportContext = {
  projectId: string;
  projectName: string;
  campaigns: Array<{ id: string; name: string }>;
};

export default function SupportInbox({ admin = false, projectContext, startInCompose = false, initialMode = 'query' }: {
  admin?: boolean;
  projectContext?: ProjectSupportContext;
  startInCompose?: boolean;
  initialMode?: 'chat' | 'query';
}) {
  const client = useQueryClient();
  const conversations = useListSupportConversations({ query: { queryKey: getListSupportConversationsQueryKey(), refetchInterval: 15_000 } });
  const [selected, setSelected] = useState<SupportConversation | null>(null);
  const [compose, setCompose] = useState(startInCompose);
  const [feedback, setFeedback] = useState('');
  const [feedbackError, setFeedbackError] = useState('');
  const [copiedError, setCopiedError] = useState(false);
  const [category, setCategory] = useState<SupportConversationInputCategory>('airdrop');
  const [subject, setSubject] = useState(startInCompose && initialMode === 'chat' ? 'Live chat' : '');
  const [firstMessage, setFirstMessage] = useState('');
  const [campaignId, setCampaignId] = useState('');
  const [reply, setReply] = useState('');
  const messages = useListSupportMessages(selected?.id ?? '', { query: { enabled: !!selected?.id, queryKey: getListSupportMessagesQueryKey(selected?.id ?? ''), refetchInterval: selected?.id ? 10_000 : false } });
  const create = useCreateSupportConversation();
  const post = usePostSupportMessage();
  const setStatus = useUpdateSupportConversationStatus();
  const refreshList = () => client.invalidateQueries({ queryKey: getListSupportConversationsQueryKey() });
  useEffect(() => setCampaignId(''), [projectContext?.projectId]);
  const copyError = async () => {
    try {
      await navigator.clipboard.writeText(feedbackError);
      setCopiedError(true);
      window.setTimeout(() => setCopiedError(false), 1500);
    } catch {
      setFeedback(`${feedback} Clipboard access failed; select and copy the error details manually.`);
    }
  };

  const startConversation = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFeedback('');
    setFeedbackError('');
    try {
      const result = await create.mutateAsync({ data: {
        category,
        subject: subject.trim(),
        body: firstMessage.trim(),
        projectId: projectContext?.projectId ?? null,
        campaignId: projectContext?.campaigns.some((campaign) => campaign.id === campaignId) ? campaignId : null,
      } });
      await refreshList();
      setSelected(result);
      setCompose(false);
      setSubject('');
      setFirstMessage('');
      setFeedback('Conversation sent. Your message is in the support queue.');
    } catch (error) {
      setFeedback('Your conversation could not be sent. Nothing was submitted; please try again.');
      setFeedbackError(errorText(error));
    }
  };

  const sendReply = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selected || !reply.trim()) return;
    setFeedback('');
    setFeedbackError('');
    try {
      await post.mutateAsync({ conversationId: selected.id, data: { body: reply.trim() } });
      setReply('');
      await Promise.all([
        client.invalidateQueries({ queryKey: getListSupportMessagesQueryKey(selected.id) }),
        refreshList(),
      ]);
      setFeedback('Reply sent.');
    } catch (error) {
      setFeedback('Reply could not be sent. Your draft remains in the message field.');
      setFeedbackError(errorText(error));
    }
  };

  const changeStatus = async (conversation: SupportConversation) => {
    const status = conversation.status === 'open' ? 'resolved' : 'open';
    setFeedback('');
    setFeedbackError('');
    try {
      await setStatus.mutateAsync({ conversationId: conversation.id, data: { status } });
      await Promise.all([
        refreshList(),
        client.invalidateQueries({ queryKey: getListSupportMessagesQueryKey(conversation.id) }),
      ]);
      setSelected((current) => current?.id === conversation.id ? { ...current, status } : current);
      setFeedback(`Conversation marked ${status}.`);
    } catch (error) {
      setFeedback('Conversation status could not be changed.');
      setFeedbackError(errorText(error));
    }
  };

  return <section className={`${card} overflow-hidden`} data-testid={admin ? 'section-admin-support-queue' : 'section-support-inbox'}>
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 px-5 py-4 sm:px-6">
      <div className="flex items-center gap-3">
        <span className="grid h-10 w-10 place-items-center rounded-xl bg-primary/10 text-primary"><LifeBuoy className="h-5 w-5" /></span>
        <div><p className="font-mono text-[9px] uppercase tracking-[.16em] text-muted-foreground">{admin ? 'Operations / support' : 'Private support'}</p><h2 className="font-display text-xl font-bold">{admin ? 'Support queue' : 'Conversations'}</h2></div>
      </div>
      {!admin && <button type="button" onClick={() => { setCompose((value) => !value); setSelected(null); }} className="min-h-10 rounded-lg bg-primary px-3.5 text-xs font-bold text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid="button-new-support-conversation">{compose ? 'Conversation history' : 'Start a conversation'}</button>}
    </div>
    {admin && <div className="px-5 pt-4 sm:px-6">
      <AdminGuidance
        purpose="Review incoming support conversations, inspect their message history, reply, and resolve or reopen a thread."
        scope="Replies and status changes apply to the selected support conversation; resolved threads can be reopened."
        confirm="Select a thread to load messages. Send a reply or use Resolve/Reopen; the queue and thread refresh after the API confirms the action."
      />
    </div>}
    <div className="grid min-h-[420px] lg:grid-cols-[minmax(240px,.7fr)_minmax(0,1.3fr)]">
      <aside className="border-b border-border/70 lg:border-b-0 lg:border-r" aria-label="Support conversation history">
        {conversations.isLoading ? <div role="status" className="space-y-3 p-4"><div className="skeleton h-20 rounded-xl" /><div className="skeleton h-20 rounded-xl" /></div>
          : conversations.isError ? <div className="p-4"><QueryErrorNotice title="Conversation history could not load." error={conversations.error} onRetry={() => conversations.refetch()} /></div>
            : conversations.data?.items.length ? <div className="divide-y divide-border/70">{conversations.data.items.map((conversation) => <button key={conversation.id} type="button" onClick={() => { setSelected(conversation); setCompose(false); setFeedback(''); }} aria-current={selected?.id === conversation.id ? 'true' : undefined} className={`w-full p-4 text-left transition hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${selected?.id === conversation.id ? 'bg-primary/[.06]' : ''}`} data-testid={`button-support-thread-${conversation.id}`}>
              <span className="flex items-center justify-between gap-2"><span className="truncate text-sm font-semibold">{conversation.subject}</span><ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" /></span>
              <span className="mt-2 flex flex-wrap items-center gap-2"><span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[9px] uppercase text-muted-foreground">{conversation.status}</span><span className="font-mono text-[9px] text-muted-foreground">{categoryNames[conversation.category]}</span></span>
               <span className="mt-2 block truncate text-[11px] text-muted-foreground">{admin ? `${conversation.createdByEmail ?? 'Email unavailable'}${conversation.projectName ? ` · ${conversation.projectName}` : ''}${conversation.campaignName ? ` / ${conversation.campaignName}` : ''}` : `${conversation.projectName ?? ''}${conversation.campaignName ? ` · ${conversation.campaignName}` : ''}` || 'Support conversation'}</span>
              <span className="mt-1 block font-mono text-[9px] text-muted-foreground">Updated {readableDate(conversation.lastMessageAt)}</span>
            </button>)}</div>
            : <div className="grid min-h-[240px] content-center justify-items-center px-6 py-8 text-center"><MessageSquareText className="h-7 w-7 text-primary/60" /><p className="mt-3 text-sm font-semibold">No conversations yet</p><p className="mt-1 max-w-xs text-xs leading-5 text-muted-foreground">{admin ? 'New member requests will appear here.' : 'Start a private thread and keep its history in one place.'}</p></div>}
      </aside>
      <div className="min-w-0 p-4 sm:p-6">
        {compose && !admin ? <form onSubmit={startConversation} className="mx-auto max-w-xl space-y-4">
          <div><p className="font-mono text-[9px] uppercase tracking-[.15em] text-primary">New support request</p><h3 className="font-display mt-1 text-2xl font-bold">What can we help with?</h3><p className="mt-1 text-xs leading-5 text-muted-foreground">This is an internal conversation attached to your signed-in account.</p></div>
          <label className="block text-xs font-semibold text-muted-foreground">Category<select required value={category} onChange={(event) => setCategory(event.target.value as SupportConversationInputCategory)} className={`${input} mt-1.5`} data-testid="select-support-category">{Object.entries(categoryNames).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          {projectContext && <div className="grid gap-3 rounded-xl border border-primary/15 bg-primary/[.035] p-3 sm:grid-cols-2">
            <p className="self-center text-xs"><span className="block font-mono text-[9px] uppercase tracking-wide text-muted-foreground">Project context</span><span className="mt-1 block font-semibold">{projectContext.projectName}</span></p>
            <label className="text-xs font-semibold text-muted-foreground">Campaign context<select value={campaignId} onChange={(event) => setCampaignId(event.target.value)} className={`${input} mt-1.5`} data-testid="select-support-campaign"><option value="">No specific campaign</option>{projectContext.campaigns.map((campaign) => <option key={campaign.id} value={campaign.id}>{campaign.name}</option>)}</select></label>
          </div>}
          <label className="block text-xs font-semibold text-muted-foreground">Subject<input required minLength={3} maxLength={180} value={subject} onChange={(event) => setSubject(event.target.value)} className={`${input} mt-1.5`} placeholder="A short summary" data-testid="input-support-subject" /></label>
          <label className="block text-xs font-semibold text-muted-foreground">First message<textarea required minLength={1} maxLength={8000} value={firstMessage} onChange={(event) => setFirstMessage(event.target.value)} className={`${input} mt-1.5 min-h-36 resize-y`} placeholder="Include the details our team needs to investigate." data-testid="input-support-message" /></label>
          <button disabled={create.isPending} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50" data-testid="button-send-support">{create.isPending ? 'Sending…' : <><Send className="h-4 w-4" />Send to support</>}</button>
        </form> : selected ? <div className="flex h-full min-h-[380px] flex-col">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border/70 pb-4">
             <div className="min-w-0"><p className="font-mono text-[9px] uppercase tracking-[.15em] text-primary">{categoryNames[selected.category]} · {selected.status}</p><h3 className="font-display mt-1 break-words text-xl font-bold">{selected.subject}</h3><p className="mt-1 text-[10px] text-muted-foreground">{admin ? `Opened by ${selected.createdByEmail ?? 'Email unavailable'} · ` : ''}Created {readableDate(selected.createdAt)}</p>{admin && (selected.projectName || selected.campaignName) && <p className="mt-1 text-xs font-semibold text-primary">Project context: {selected.projectName || 'Project unavailable'}{selected.campaignName ? ` · ${selected.campaignName}` : ''}</p>}</div>
            {admin && <button type="button" onClick={() => void changeStatus(selected)} disabled={setStatus.isPending} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-border px-3 text-xs font-semibold hover:bg-secondary disabled:opacity-50" data-testid="button-toggle-support-status">{selected.status === 'open' ? 'Resolve' : 'Reopen'}</button>}
          </div>
          <div className="flex-1 space-y-3 overflow-y-auto py-4" aria-live="polite">
            {messages.isLoading ? <div role="status" className="space-y-3"><div className="skeleton h-16 rounded-xl" /><div className="skeleton h-20 rounded-xl" /></div>
                : messages.isError ? <QueryErrorNotice title="Messages could not load." error={messages.error} onRetry={() => messages.refetch()} />
                : !messages.data?.items.length ? <p className="text-xs text-muted-foreground">No messages are available in this conversation.</p>
                  : messages.data.items.map((message) => <article key={message.id} className={`max-w-[92%] rounded-xl border p-3 ${message.senderRole === 'admin' || message.senderRole === 'super_admin' ? 'ml-auto border-primary/20 bg-primary/[.06]' : 'border-border/70 bg-background'}`} data-testid={`support-message-${message.id}`}>
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1"><p className="text-[10px] font-bold">{message.senderEmail ?? (message.senderRole === 'admin' || message.senderRole === 'super_admin' ? 'Airdrop Launchpad support' : 'Account member')}<span className="ml-2 font-mono font-normal uppercase text-muted-foreground">{message.senderRole.replace('_', ' ')}</span></p><time className="font-mono text-[9px] text-muted-foreground">{readableDate(message.createdAt)}</time></div>
                    <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6">{message.body}</p>
                  </article>)}
          </div>
          {(!admin || selected.status === 'open') && <form onSubmit={sendReply} className="border-t border-border/70 pt-4">
            <label htmlFor="support-reply" className="sr-only">Reply to conversation</label><textarea id="support-reply" required maxLength={8000} value={reply} onChange={(event) => setReply(event.target.value)} className={`${input} min-h-20 resize-y`} placeholder="Write a reply…" data-testid="input-support-reply" />
            <div className="mt-2 flex items-center justify-between gap-3"><p className="text-[10px] text-muted-foreground">Replies are stored in this conversation history.</p><button disabled={post.isPending || !reply.trim()} className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-primary px-3.5 text-xs font-bold text-primary-foreground disabled:opacity-50" data-testid="button-reply-support">{post.isPending ? 'Sending…' : <><Send className="h-3.5 w-3.5" />Send reply</>}</button></div>
          </form>}
        </div> : <div className="grid h-full min-h-[330px] content-center justify-items-center rounded-xl border border-dashed border-border/80 bg-background/60 px-6 text-center"><ShieldCheck className="h-8 w-8 text-primary/60" /><h3 className="font-display mt-3 text-lg font-bold">{admin ? 'Choose a request' : 'Your support history'}</h3><p className="mt-1 max-w-sm text-xs leading-5 text-muted-foreground">{admin ? 'Select a conversation to review the full exchange and respond.' : 'Select a thread to read its messages and send a follow-up.'}</p></div>}
      </div>
    </div>
    {feedback && <div role={feedbackError ? 'alert' : 'status'} className={`flex flex-wrap items-center gap-2 border-t px-5 py-3 text-xs ${feedbackError ? 'border-amber-300 bg-amber-50 text-amber-950' : 'border-primary/15 bg-primary/[.04] text-primary'}`}>{feedbackError ? <AlertCircle className="h-4 w-4" /> : <Check className="h-4 w-4" />}<span>{feedback}</span>{feedbackError && <><code className="w-full break-words font-mono text-[10px]">{feedbackError}</code><button type="button" onClick={() => void copyError()} className="inline-flex items-center gap-1 rounded-md border border-current/20 px-2 py-1 font-semibold"><Copy className="h-3 w-3" />{copiedError ? 'Copied' : 'Copy details'}</button></>}<button type="button" onClick={() => { setFeedback(''); setFeedbackError(''); }} className="ml-auto underline">Dismiss</button></div>}
  </section>;
}
