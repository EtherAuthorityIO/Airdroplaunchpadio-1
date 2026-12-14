import {
  Component,
  type ComponentType,
  type ErrorInfo,
  type ReactNode,
} from 'react';
import { useState } from 'react';
import { Copy, RefreshCw } from 'lucide-react';
import { safeErrorDetails } from '@/lib/error-feedback';
import { attemptChunkReload } from '@/lib/chunk-recovery';

export interface ErrorFallbackProps {
  error: Error;
  resetError: () => void;
}

interface ErrorBoundaryProps {
  children: ReactNode;
  FallbackComponent?: ComponentType<ErrorFallbackProps>;
  /** Changing this clears a caught error. Pass the route to recover on navigation. */
  resetKey?: unknown;
}

interface ErrorBoundaryState {
  error: Error | null;
}

function toError(value: unknown): Error {
  if (value instanceof Error) {
    return value;
  }
  if (typeof value === 'string') {
    return new Error(value);
  }
  try {
    return new Error(JSON.stringify(value));
  } catch {
    return new Error(String(value));
  }
}

function DefaultFallback({ error, resetError }: ErrorFallbackProps) {
  const [copyState, setCopyState] = useState('');
  const details = safeErrorDetails(error);
  const needsPageReload = isDynamicModuleLoadError(error);
  const copyDetails = async () => {
    try {
      await navigator.clipboard.writeText(details);
      setCopyState('Error details copied.');
    } catch {
      setCopyState('Clipboard access failed. Select the error details to copy them.');
    }
  };
  return (
    <main role="alert" aria-live="assertive" className="min-h-[100dvh] w-full flex items-center justify-center bg-background p-6" data-testid="global-error-boundary">
      <section className="w-full max-w-lg rounded-2xl border border-destructive/25 bg-card p-6 shadow-xl sm:p-8">
        <div className="flex items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-destructive/10 text-destructive" aria-hidden="true">!</span>
          <div>
            <h1 className="font-display text-xl font-bold text-foreground">
          Something went wrong
            </h1>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              {needsPageReload
                ? 'A page module could not be downloaded. Reloading will request a fresh copy; your saved content is not changed by this reload.'
                : 'This page hit an error. The rest of the app may still be available. Review the safe error summary, then retry or return to the previous page.'}
            </p>
          </div>
        </div>
        <pre className="mt-4 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-border bg-muted/40 p-3 text-left font-mono text-xs text-foreground" data-testid="global-error-details">{details}</pre>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" onClick={() => needsPageReload ? window.location.reload() : resetError()} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid="button-retry-global-error"><RefreshCw className="h-4 w-4" />{needsPageReload ? 'Reload page' : 'Try again'}</button>
          <button type="button" onClick={() => void copyDetails()} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border px-4 text-sm font-semibold hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid="button-copy-global-error"><Copy className="h-4 w-4" />{copyState === 'Error details copied.' ? 'Copied' : 'Copy details'}</button>
        </div>
        {copyState && <p role="status" className="mt-2 text-xs text-muted-foreground">{copyState}</p>}
      </section>
    </main>
  );
}

export function isDynamicModuleLoadError(error: Error): boolean {
  return /failed to fetch dynamically imported module|importing a module script failed|error loading dynamically imported module|chunkloaderror|loading chunk .* failed/i.test(error.message);
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { error: toError(error) };
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    const normalized = toError(error);
    console.error(
      'ErrorBoundary caught an error:',
      normalized,
      info.componentStack,
    );
    if (import.meta.env.PROD && isDynamicModuleLoadError(normalized)) {
      attemptChunkReload();
    }
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (
      this.state.error !== null &&
      prevProps.resetKey !== this.props.resetKey
    ) {
      this.resetError();
    }
  }

  resetError = (): void => {
    this.setState({ error: null });
  };

  render(): ReactNode {
    const { error } = this.state;
    if (error === null) {
      return this.props.children;
    }
    const Fallback = this.props.FallbackComponent ?? DefaultFallback;
    return <Fallback error={error} resetError={this.resetError} />;
  }
}
