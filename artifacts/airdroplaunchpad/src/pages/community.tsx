import { Link } from 'wouter';
import { BrandLogo } from '@/components/brand-mark';
import CommunityActivityStream from '@/components/community-activity-stream';

export default function CommunityPage() {
  return <main className="min-h-[100dvh] bg-background px-5 pb-12 sm:px-8">
    <header className="mx-auto flex max-w-7xl items-center justify-between py-5"><Link href="/" data-testid="link-community-home"><BrandLogo /></Link><Link href="/discover" className="rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-secondary" data-testid="link-community-discover">Campaign discovery</Link></header>
    <section className="mx-auto max-w-7xl"><h1 className="font-display text-3xl font-bold">Community activity</h1><p className="mt-2 text-sm text-muted-foreground">Recent platform events, as configured by Admin.</p><CommunityActivityStream /></section>
  </main>;
}
