import { memo, useEffect, useState } from 'react';

type LiveCountdownProps = {
  endsAt: string;
  compact?: boolean;
  className?: string;
  testId?: string;
};

function getEndTimestamp(value: string): number | null {
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (dateOnly) {
    const [, yearValue, monthValue, dayValue] = dateOnly;
    const year = Number(yearValue);
    const month = Number(monthValue);
    const day = Number(dayValue);
    const timestamp = Date.UTC(year, month - 1, day, 23, 59, 59, 999);
    const parsed = new Date(timestamp);
    if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month - 1 || parsed.getUTCDate() !== day) return null;
    return timestamp;
  }

  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? timestamp : null;
}

export const LiveCountdown = memo(function LiveCountdown({
  endsAt,
  compact = false,
  className = '',
  testId = 'live-countdown',
}: LiveCountdownProps) {
  const target = getEndTimestamp(endsAt);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const initialTime = Date.now();
    setNow(initialTime);
    if (target === null || target <= initialTime) return;
    const interval = window.setInterval(() => {
      const currentTime = Date.now();
      setNow(currentTime);
      if (currentTime >= target) window.clearInterval(interval);
    }, 1000);
    return () => window.clearInterval(interval);
  }, [target]);

  if (target === null) return null;

  const secondsRemaining = Math.max(0, Math.ceil((target - now) / 1000));
  if (secondsRemaining === 0) {
    return <div role="status" className={`rounded-lg border border-border bg-background/80 px-3 py-2 text-xs font-semibold text-muted-foreground ${className}`} data-testid={testId}>Ended</div>;
  }

  const units = [
    { label: 'DAYS', value: Math.floor(secondsRemaining / 86_400) },
    { label: 'HOURS', value: Math.floor((secondsRemaining % 86_400) / 3_600) },
    { label: 'MINUTES', value: Math.floor((secondsRemaining % 3_600) / 60) },
    { label: 'SECONDS', value: secondsRemaining % 60 },
  ];
  const description = units.map(({ label, value }) => `${value} ${label.toLowerCase()}`).join(', ');

  return (
    <div
      role="timer"
      aria-label={`Ends in ${description}`}
      aria-live="off"
      className={`w-full ${className}`}
      data-testid={testId}
    >
      <p className="mb-1.5 font-mono text-[8px] font-semibold uppercase tracking-[.14em] text-muted-foreground">Ends In</p>
      <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
        {units.map(({ label, value }) => (
          <div key={label} className={`min-w-0 rounded-lg border border-primary/15 bg-background/85 text-center shadow-sm ${compact ? 'px-1 py-1.5 sm:px-1.5' : 'px-1.5 py-2 sm:px-2 sm:py-2.5'}`}>
            <span data-testid={`${testId}-${label.toLowerCase()}`} className={`block font-display font-bold tabular-nums leading-none text-foreground ${compact ? 'text-lg sm:text-xl' : 'text-xl sm:text-3xl'}`}>
              {String(value).padStart(2, '0')}
            </span>
            <span className="mt-1 block truncate font-mono text-[7px] font-medium tracking-wide text-muted-foreground sm:text-[8px]">{label}</span>
          </div>
        ))}
      </div>
    </div>
  );
});
