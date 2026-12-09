import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { QrCode, ShieldCheck, X } from 'lucide-react';

export function TaskQrModal({
  open,
  title,
  url,
  rewardText,
  onClose,
}: {
  open: boolean;
  title: string;
  url: string;
  rewardText?: string;
  onClose: () => void;
}) {
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const [svgDataUrl, setSvgDataUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !url) return;
    let active = true;
    setError(null);
    setSvgDataUrl(null);
    void QRCode.toString(url, {
      type: 'svg',
      width: 240,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#17302f', light: '#ffffff' },
    })
      .then((svg) => {
        if (!active) return;
        setSvgDataUrl(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
      })
      .catch(() => {
        if (!active) return;
        setError('QR code could not be generated for this link.');
      });
    return () => {
      active = false;
    };
  }, [open, url]);

  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      previousFocus?.focus();
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-[#132d31]/60 p-4 backdrop-blur-[2px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      data-testid="modal-task-qr"
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="task-qr-modal-title"
        className="w-full max-w-md overflow-hidden rounded-2xl border border-card-border bg-card shadow-[0_26px_90px_-34px_rgba(11,48,47,.5)]"
      >
        <header className="flex items-start justify-between gap-3 border-b border-border/80 bg-background/70 px-5 py-4">
          <div className="min-w-0">
            <p className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[.15em] text-primary">
              <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
              Scan task destination
            </p>
            <h3 id="task-qr-modal-title" className="font-display mt-1 text-lg font-bold leading-snug">
              {title}
            </h3>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close QR code modal"
            data-testid="button-close-task-qr-icon"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-border text-muted-foreground transition hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="space-y-4 p-5 text-center">
          {rewardText && (
            <p className="inline-flex rounded-full bg-[#e5f2ec] px-3 py-1 font-mono text-xs font-semibold text-[#176b64]">
              Configured reward: {rewardText}
            </p>
          )}
          <div className="mx-auto grid h-64 w-64 place-items-center rounded-2xl border border-border bg-white p-3 shadow-sm">
            {error ? (
              <p role="alert" className="px-3 text-xs text-destructive" data-testid="error-task-qr">
                {error}
              </p>
            ) : svgDataUrl ? (
              <img
                src={svgDataUrl}
                alt={`QR code for ${title}`}
                className="h-60 w-60"
                data-testid="img-task-qr"
              />
            ) : (
              <p role="status" className="text-xs text-muted-foreground">
                Generating QR code…
              </p>
            )}
          </div>

          <div className="rounded-xl border border-border/80 bg-background/70 px-3 py-2.5 text-left">
            <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
              Official destination URL
            </p>
            <p className="mt-1 break-all font-mono text-xs text-foreground" data-testid="text-task-qr-url">
              {url}
            </p>
          </div>

          <p
            className="flex items-start gap-2 rounded-xl border border-[#d9e7e2] bg-[#f0f6f2] p-3 text-left text-xs leading-5 text-[#45615b]"
            data-testid="text-task-qr-notice"
          >
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <span>
              Scanning or opening this QR code does not complete the task or grant a reward. Complete the task requirements and verify your participation to qualify.
            </span>
          </p>

          <button
            type="button"
            onClick={onClose}
            data-testid="button-close-task-qr"
            className="inline-flex min-h-10 w-full items-center justify-center rounded-lg bg-primary px-4 py-2 text-xs font-bold text-primary-foreground transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Close
          </button>
        </div>
      </section>
    </div>
  );
}
