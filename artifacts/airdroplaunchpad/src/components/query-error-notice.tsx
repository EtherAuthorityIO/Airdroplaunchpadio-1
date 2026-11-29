import { useState } from 'react';
import { Copy, RefreshCw } from 'lucide-react';
import { safeErrorDetails } from '@/lib/error-feedback';

export default function QueryErrorNotice({ title, error, onRetry }: {
  title: string;
  error: unknown;
  onRetry?: () => unknown;
}) {
  const [copyState, setCopyState] = useState('');
  const [retrying, setRetrying] = useState(false);
  const retry = async () => {
    if (!onRetry || retrying) return;
    setRetrying(true);
    try {
      await onRetry();
    } catch {
      // The query's error state and global error feedback remain visible.
    } finally {
      setRetrying(false);
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(safeErrorDetails(error));
      setCopyState('Error copied');
    } catch {
      setCopyState('Copy unavailable. Select the error text to copy it.');
    }
  };
  return <div role="alert" className="rounded-lg border border-destructive/20 bg-destructive/[.04] p-3 text-xs text-destructive">
    <p className="font-semibold">{title}</p>
    <code className="mt-1 block whitespace-pre-wrap break-words font-mono text-[10px]">{safeErrorDetails(error)}</code>
    <div className="mt-2 flex flex-wrap items-center gap-2">
      {onRetry && <button type="button" onClick={() => void retry()} disabled={retrying} className="inline-flex items-center gap-1 rounded-md border border-current/20 px-2 py-1 font-semibold disabled:opacity-50"><RefreshCw className={`h-3 w-3 ${retrying ? 'animate-spin' : ''}`} />{retrying ? 'Retrying…' : 'Retry'}</button>}
      <button type="button" onClick={() => void copy()} className="inline-flex items-center gap-1 rounded-md border border-current/20 px-2 py-1 font-semibold"><Copy className="h-3 w-3" />Copy details</button>
      {copyState && <span role="status">{copyState}</span>}
    </div>
  </div>;
}
