import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getListMyNotificationsQueryKey,
  useListMyNotifications,
  useMarkNotificationRead,
} from '@workspace/api-client-react';
import { Bell, CheckCheck, LoaderCircle } from 'lucide-react';
import { Link } from 'wouter';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import TelegramLinks from '@/components/telegram-links';
import QueryErrorNotice from '@/components/query-error-notice';
import { safeErrorDetails } from '@/lib/error-feedback';

function date(value: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}

export default function UserPanelHeaderActions({ pollWhileClosed = true }: { pollWhileClosed?: boolean } = {}) {
  const client = useQueryClient();
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [actionError, setActionError] = useState('');
  const [errorCopied, setErrorCopied] = useState(false);
  const inbox = useListMyNotifications({
    query: {
      queryKey: getListMyNotificationsQueryKey(),
      enabled: notificationsOpen || pollWhileClosed,
      refetchInterval: pollWhileClosed ? 15000 : false,
      refetchOnWindowFocus: true,
    },
  });
  const markRead = useMarkNotificationRead();

  const readNotification = (notificationId: string) => {
    setActionError('');
    setErrorCopied(false);
    markRead.mutate({ notificationId }, {
      onSuccess: async () => {
        await client.invalidateQueries({ queryKey: getListMyNotificationsQueryKey() });
      },
      onError: (error) => setActionError(safeErrorDetails(error)),
    });
  };
  const copyError = async () => {
    try {
      await navigator.clipboard.writeText(actionError);
      setErrorCopied(true);
    } catch {
      setActionError(`${actionError}\nClipboard access failed. Select and copy these details manually.`);
    }
  };

  return <div className="flex items-center gap-2" data-testid="user-panel-header-actions">
    <TelegramLinks scope="header" />

    <Popover open={notificationsOpen} onOpenChange={setNotificationsOpen}>
      <PopoverTrigger asChild>
        <button type="button" aria-label={inbox.data?.unreadCount ? `Notifications, ${inbox.data.unreadCount} unread` : 'Notifications'} aria-expanded={notificationsOpen} title="Notifications" className="relative grid h-10 w-10 place-items-center rounded-lg border border-border bg-card text-foreground transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid="button-header-notifications">
          <Bell aria-hidden="true" className="h-4.5 w-4.5" />
          {!!inbox.data?.unreadCount && <span className="absolute -right-1 -top-1 min-w-5 rounded-full bg-primary px-1 py-0.5 text-center font-mono text-[9px] font-bold leading-4 text-primary-foreground" data-testid="badge-header-unread-count">{inbox.data.unreadCount > 99 ? '99+' : inbox.data.unreadCount}</span>}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(24rem,calc(100vw-2rem))] p-0" data-testid="menu-header-notifications">
        <div className="flex items-center justify-between gap-3 border-b border-border/70 p-4">
          <div><p className="font-mono text-[9px] uppercase tracking-[.14em] text-muted-foreground">Your inbox</p><h2 className="mt-1 text-sm font-bold">Notifications</h2></div>
          {inbox.data && <span className="rounded-full bg-secondary px-2.5 py-1 font-mono text-[10px]">{inbox.data.unreadCount} unread</span>}
        </div>
        {actionError && <div role="alert" className="border-b border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-950"><p className="whitespace-pre-wrap break-words">{actionError}</p><button type="button" onClick={() => void copyError()} className="mt-2 rounded border border-amber-300 px-2 py-1 font-semibold">{errorCopied ? 'Copied' : 'Copy details'}</button></div>}
        {inbox.isLoading ? <div role="status" className="space-y-2 p-4"><div className="skeleton h-14 rounded-lg" /><div className="skeleton h-14 rounded-lg" /></div>
          : inbox.isError ? <div className="p-4"><QueryErrorNotice title="Notifications could not load." error={inbox.error} onRetry={() => inbox.refetch()} /></div>
            : !inbox.data?.items.length ? <p className="px-4 py-8 text-center text-xs text-muted-foreground">Your inbox is clear.</p>
              : <div className="max-h-[min(60vh,28rem)] divide-y divide-border/70 overflow-y-auto">
                {inbox.data.items.slice(0, 8).map((item) => <article key={item.id} className={`p-3.5 ${item.readAt ? '' : 'bg-primary/[.035]'}`} data-testid={`header-notification-${item.id}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0"><div className="flex flex-wrap items-center gap-1.5"><h3 className="break-words text-xs font-bold">{item.subject}</h3>{!item.readAt && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary" aria-label="Unread" />}</div><p className="mt-1 whitespace-pre-wrap break-words text-[11px] leading-5 text-muted-foreground">{item.body}</p><p className="mt-1 font-mono text-[9px] text-muted-foreground">{date(item.createdAt)}</p></div>
                    {!item.readAt && <button type="button" onClick={() => readNotification(item.id)} disabled={markRead.isPending} aria-label={`Mark ${item.subject} as read`} className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-md border border-border px-2 text-[10px] font-semibold hover:bg-secondary disabled:opacity-50" data-testid={`button-header-mark-read-${item.id}`}>{markRead.isPending ? <LoaderCircle className="h-3 w-3 animate-spin" /> : <CheckCheck className="h-3 w-3" />}<span className="sr-only sm:not-sr-only">Read</span></button>}
                  </div>
                </article>)}
              </div>}
        <div className="flex items-center justify-between gap-3 border-t border-border/70 p-3">
          <span className="text-[10px] text-muted-foreground">{inbox.data ? `Showing ${Math.min(8, inbox.data.items.length)} of ${inbox.data.items.length}` : 'Notifications refresh automatically'}</span>
          <Link href="/panel/user#user-notifications" onClick={() => setNotificationsOpen(false)} className="rounded-lg px-2.5 py-2 text-xs font-bold text-primary hover:bg-primary/5" data-testid="link-header-see-all-notifications">See all</Link>
        </div>
      </PopoverContent>
    </Popover>
  </div>;
}
