export function BrandMark({ className = 'h-8 w-8' }: { className?: string }) {
  return (
    <img src={`${import.meta.env.BASE_URL}brand/symbol.png`} alt="" aria-hidden="true" className={`object-contain ${className}`} />
  );
}

/** Original horizontal artwork; preserve its aspect ratio and minimum 120px width. */
export function BrandLogo({ className = '', reversed = false }: { className?: string; reversed?: boolean }) {
  return <img src={`${import.meta.env.BASE_URL}brand/logo-${reversed ? 'reversed' : 'full-colour'}.png`} alt="Airdrop Launchpad" className={`h-auto w-44 min-w-[120px] object-contain sm:w-56 ${className}`} />;
}
