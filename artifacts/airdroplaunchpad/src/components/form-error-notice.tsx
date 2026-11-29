import { useState } from 'react';
import { Copy, CircleAlert } from 'lucide-react';

export default function FormErrorNotice({ message, testId }: { message: string; testId?: string }) {
  const [copyState, setCopyState] = useState('');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message);
      setCopyState('Validation message copied.');
    } catch {
      setCopyState('Clipboard unavailable. Select the message above to copy it.');
    }
  };
  return <div role="alert" aria-live="assertive" data-testid={testId} className="flex flex-wrap items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">
    <CircleAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
    <span className="min-w-0 flex-1">{message}</span>
    <button type="button" onClick={() => void copy()} className="inline-flex min-h-7 items-center gap-1 rounded-md border border-current/20 px-2 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><Copy className="h-3 w-3" />{copyState === 'Validation message copied.' ? 'Copied' : 'Copy details'}</button>
    {copyState && <span role="status" className="basis-full text-[10px]">{copyState}</span>}
  </div>;
}
