import { Link } from 'wouter';
import { ArrowLeft } from 'lucide-react';
import { BrandMark } from '@/components/brand-mark';

export default function NotFound() {
  return (
    <main className="relative min-h-[100dvh] w-full flex items-center justify-center px-6 bg-background">
      <div className="absolute inset-0 grid-field pointer-events-none" aria-hidden="true" />
      <div className="relative max-w-md text-center rise">
        <BrandMark className="h-10 w-10 mx-auto" />
        <p className="mt-8 font-mono text-sm text-primary" data-testid="text-status-code">404</p>
        <h1 className="font-display mt-2 text-4xl font-bold">This page does not exist.</h1>
        <p className="mt-4 text-muted-foreground">
          Only the technical foundation status page is available during Phase 1.
        </p>
        <Link
          href="/"
          data-testid="link-home"
          className="mt-8 inline-flex items-center gap-2 rounded-lg bg-primary px-5 py-3 font-semibold text-primary-foreground transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to foundation status
        </Link>
      </div>
    </main>
  );
}
