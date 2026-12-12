import { useAuth } from '@/lib/app-auth';
import { Redirect, useLocation } from 'wouter';
import { LifeBuoy, MoveLeft } from 'lucide-react';
import { Link } from 'wouter';
import SupportInbox from '@/components/support-inbox';

export default function SupportPage() {
  const { isLoaded, isSignedIn } = useAuth();
  const [location] = useLocation();
  const mode = new URLSearchParams(window.location.search).get('mode') === 'chat' ? 'chat' : 'query';
  if (!isLoaded) return <main className="min-h-[100dvh] bg-background px-5 py-12"><div role="status" className="mx-auto max-w-5xl space-y-4"><div className="skeleton h-12 rounded-xl" /><div className="skeleton h-96 rounded-2xl" /></div></main>;
  if (!isSignedIn) return <Redirect to="/login" />;
  return <main className="min-h-[100dvh] bg-background px-5 py-8 sm:px-8 sm:py-12">
    <div className="mx-auto max-w-6xl">
      <Link href="/" className="inline-flex items-center gap-2 text-xs font-semibold text-muted-foreground hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><MoveLeft className="h-4 w-4" />Back to discovery</Link>
      <header className="my-6 overflow-hidden rounded-2xl bg-[#173f45] text-[#f3f4e8]">
        <div className="grid-field grid gap-5 p-6 sm:grid-cols-[1fr_auto] sm:items-end sm:p-8">
          <div><p className="font-mono text-[10px] uppercase tracking-[.18em] text-[#b2d3c9]">Airdrop Launchpad / member care</p><h1 className="font-display mt-2 text-3xl font-bold">{mode === 'chat' ? 'Live chat with support.' : 'Support, with context.'}</h1><p className="mt-2 max-w-xl text-sm leading-6 text-[#d1e1d9]">Keep every question and reply in a private, signed-in conversation. Choose a category so the right team can review it.</p></div>
          <span className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 text-xs text-[#d1e1d9]"><LifeBuoy className="h-4 w-4" />Private account history</span>
        </div>
      </header>
      <SupportInbox key={location} startInCompose initialMode={mode} />
      <p className="mt-5 text-center text-[10px] leading-5 text-muted-foreground">Support conversations are visible to you and authorized Airdrop Launchpad administrators.</p>
    </div>
  </main>;
}
