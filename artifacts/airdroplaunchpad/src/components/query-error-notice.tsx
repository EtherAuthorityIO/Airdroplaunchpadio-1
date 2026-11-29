import { useState } from 'react';
import { Copy, RefreshCw } from 'lucide-react';

function readableError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export default function QueryErrorNotice({ title, error, onRetry }: {
  title: string;
  error: unknown;
  onRetry?: () => void;
}) {
  const [copyState, setCopyState] = useState('');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(readableError(error));
      setCopyState('Error copied');
    } catch {
      setCopyState('Copy unavailable. Select the error text to copy it.');
    }
  };
  return <div role="alert" className="rounded-lg border border-destructive/20 bg-destructive/[.04] p-3 text-xs text-destructive">
    <p className="font-semibold">{title}</p>
    <code className="mt-1 block break-words font-mono text-[10px]">{readableError(error)}</code>
    <div className="mt-2 flex flex-wrap items-center gap-2">
      {onRetry && <button type="button" onClick={onRetry} className="inline-flex items-center gap-1 rounded-md border border-current/20 px-2 py-1 font-semibold"><RefreshCw className="h-3 w-3" />Retry</button>}
      <button type="button" onClick={() => void copy()} className="inline-flex items-center gap-1 rounded-md border border-current/20 px-2 py-1 font-semibold"><Copy className="h-3 w-3" />Copy details</button>
      {copyState && <span role="status">{copyState}</span>}
    </div>
  </div>;
}
