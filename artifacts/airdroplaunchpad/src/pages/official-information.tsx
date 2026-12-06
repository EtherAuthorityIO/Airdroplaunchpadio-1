import { useGetPublicOfficialInformation, getGetPublicOfficialInformationQueryKey } from '@workspace/api-client-react';
import { AlertCircle, ArrowDownToLine, FileText, ShieldCheck } from 'lucide-react';
import { Link } from 'wouter';
import { BrandLogo } from '@/components/brand-mark';
import PublicFooter from '@/components/public-footer';
import { safeErrorDetails } from '@/lib/error-feedback';
import { useState } from 'react';

function PublishedHtml({ html }: { html: string }) {
  return <div className="official-prose" dangerouslySetInnerHTML={{ __html: html }} />;
}

export default function OfficialInformationPage() {
  const [copyStatus, setCopyStatus] = useState('');
  const information = useGetPublicOfficialInformation({
    query: { queryKey: getGetPublicOfficialInformationQueryKey(), refetchInterval: 60_000 },
  });
  const copyError = async () => {
    try {
      await navigator.clipboard.writeText(safeErrorDetails(information.error));
      setCopyStatus('Error details copied.');
    } catch {
      setCopyStatus('Clipboard unavailable. Select the error details to copy them.');
    }
  };
  const visible = information.data
    ? [
        information.data.roadmap && { id: 'roadmap', title: 'Roadmap', kind: 'document' as const, data: information.data.roadmap },
        information.data.tokenDetails && { id: 'token', title: 'Token information', kind: 'html' as const, data: information.data.tokenDetails },
        information.data.airdropDetails && { id: 'airdrop', title: 'Airdrop information', kind: 'html' as const, data: information.data.airdropDetails },
      ].filter((item): item is NonNullable<typeof item> => Boolean(item))
    : [];

  return <div className="min-h-[100dvh] bg-background text-foreground">
    <header className="border-b border-border/70 bg-background/90">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-5 py-4 sm:px-8">
        <Link href="/" aria-label="Airdrop Launchpad home" className="rounded-md" data-testid="link-official-info-brand"><BrandLogo /></Link>
        <nav aria-label="Site navigation" className="flex flex-wrap items-center gap-1">
          <Link href="/discover" className="rounded-lg px-3 py-2 text-xs font-semibold text-foreground/75 hover:bg-secondary" data-testid="link-official-info-discover">Discover</Link>
          <Link href="/calendar" className="rounded-lg px-3 py-2 text-xs font-semibold text-foreground/75 hover:bg-secondary" data-testid="link-official-info-calendar">Calendar</Link>
          <Link href="/official-info" aria-current="page" className="rounded-lg bg-primary/10 px-3 py-2 text-xs font-bold text-primary" data-testid="link-official-info-current">Official information</Link>
          <Link href="/login?panel=user" className="rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-secondary" data-testid="link-official-info-account">Account</Link>
        </nav>
      </div>
    </header>
    <main className="mx-auto max-w-7xl px-5 pb-16 pt-7 sm:px-8 sm:pt-12">
      <section className="relative overflow-hidden rounded-[1.75rem] bg-[#17302f] px-6 py-9 text-[#eef3e4] sm:px-10 sm:py-12" data-testid="official-info-intro">
        <div className="hero-grid pointer-events-none absolute inset-0 opacity-60" aria-hidden="true" />
        <div className="relative max-w-3xl">
          <p className="inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-[.19em] text-[#d9dc7a]"><ShieldCheck className="h-4 w-4" /> Airdrop Launchpad / verified source</p>
          <h1 className="font-display mt-4 text-4xl font-bold leading-[1.04] tracking-[-.04em] sm:text-6xl" data-testid="heading-official-info">Official information.<br /><span className="text-[#9fd0c4]">Nothing assumed.</span></h1>
          <p className="mt-5 max-w-2xl text-sm leading-7 text-[#c9dbd5] sm:text-base">The current official roadmap, token information and airdrop information published by the Airdrop Launchpad team. If a section is not published, it is not shown here.</p>
        </div>
        <div className="pointer-events-none absolute -bottom-28 -right-12 hidden h-80 w-80 rounded-full border border-white/10 sm:block" aria-hidden="true"><div className="absolute inset-8 rounded-full border border-white/10"><div className="absolute inset-8 rounded-full border border-white/10" /></div></div>
      </section>

      {information.isLoading ? <div role="status" aria-label="Loading official information" className="mt-8 grid gap-4 lg:grid-cols-[.75fr_1.25fr]">
        <div className="skeleton h-48 rounded-2xl" /><div className="space-y-4"><div className="skeleton h-40 rounded-2xl" /><div className="skeleton h-40 rounded-2xl" /></div>
      </div> : information.isError ? <section role="alert" className="mt-8 rounded-2xl border border-destructive/25 bg-card p-6" data-testid="error-official-information">
        <AlertCircle className="h-5 w-5 text-destructive" /><h2 className="mt-3 font-display text-xl font-bold">Official information is unavailable</h2><p className="mt-1 text-sm text-muted-foreground">We could not retrieve the published information. Please try again.</p>
        <p className="mt-3 break-words font-mono text-[10px] text-destructive" data-testid="details-official-information-error">{safeErrorDetails(information.error)}</p>
        <button type="button" onClick={() => void information.refetch()} className="mt-4 rounded-lg bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground" data-testid="button-retry-official-information">Try again</button>
        <button type="button" onClick={() => void copyError()} className="ml-2 mt-4 rounded-lg border border-border px-4 py-2.5 text-sm font-bold" data-testid="button-copy-official-information-error">Copy details</button>
        {copyStatus && <p role="status" className="mt-2 text-xs text-muted-foreground">{copyStatus}</p>}
      </section> : !visible.length ? <section className="mt-8 rounded-2xl border border-dashed border-border bg-card/60 px-6 py-14 text-center" data-testid="empty-official-information">
        <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-secondary text-primary"><ShieldCheck className="h-5 w-5" /></span>
        <h2 className="font-display mt-4 text-xl font-bold">No official information published yet</h2>
        <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">When the Airdrop Launchpad team publishes official information, it will appear here. No draft or unpublished material is shown.</p>
      </section> : <div className="mt-8 grid gap-5 lg:grid-cols-[minmax(0,.72fr)_minmax(0,1.28fr)]">
        <aside className="h-fit rounded-2xl border border-card-border bg-card p-5 sm:p-6" data-testid="official-info-index">
          <p className="font-mono text-[9px] uppercase tracking-[.17em] text-primary">Published sections</p>
          <ol className="mt-4 space-y-1">
            {visible.map((item, index) => <li key={item.id}>
              <a href={`#official-${item.id}`} className="flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-semibold transition hover:bg-secondary" data-testid={`link-official-section-${item.id}`}>
                <span className="font-mono text-[10px] text-muted-foreground">0{index + 1}</span><span>{item.title}</span>
              </a>
            </li>)}
          </ol>
          <div className="mt-5 border-t border-border/80 pt-4 text-xs leading-5 text-muted-foreground">This page reflects information that has been made public by the platform administrators.</div>
        </aside>
        <div className="space-y-5">
          {visible.map((item, index) => <section id={`official-${item.id}`} key={item.id} className="scroll-mt-24 overflow-hidden rounded-2xl border border-card-border bg-card" data-testid={`section-public-official-${item.id}`}>
            <header className="flex items-center gap-4 border-b border-border/70 bg-background/45 px-5 py-4 sm:px-7">
              <span className="font-mono text-[10px] text-primary">0{index + 1}</span><h2 className="font-display text-xl font-bold sm:text-2xl">{item.title}</h2>
            </header>
            <div className="p-5 sm:p-7">
              {item.kind === 'document' ? <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-background p-4">
                <span className="flex min-w-0 items-center gap-3"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><FileText className="h-5 w-5" /></span><span className="min-w-0"><span className="block text-sm font-bold">{item.data.title}</span><span className="mt-1 block truncate font-mono text-[10px] text-muted-foreground">{item.data.fileName}</span></span></span>
                <span className="flex flex-wrap gap-2">
                  <a href={item.data.documentUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-bold text-primary-foreground" data-testid="link-public-roadmap-pdf"><FileText className="h-3.5 w-3.5" />Open PDF</a>
                  <a href={`${item.data.documentUrl}?download=true`} className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-xs font-bold hover:bg-secondary" data-testid="link-download-public-roadmap-pdf"><ArrowDownToLine className="h-3.5 w-3.5" />Download PDF</a>
                </span>
              </div> : <PublishedHtml html={item.data.html} />}
            </div>
          </section>)}
        </div>
      </div>}
    </main>
    <div className="mx-auto max-w-7xl px-5 sm:px-8"><PublicFooter /></div>
  </div>;
}
