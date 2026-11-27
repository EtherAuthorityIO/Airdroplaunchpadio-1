export function BrandMark({ className = 'h-8 w-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect width="32" height="32" rx="9" fill="hsl(var(--primary))" />
      <path d="M16 6c4.5 3 6 7.5 6 11.5H10C10 13.5 11.5 9 16 6z" fill="hsl(210 100% 99%)" />
      <path d="M10 19h12l-6 7z" fill="hsl(196 90% 70%)" />
    </svg>
  );
}
