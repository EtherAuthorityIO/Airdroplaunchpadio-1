import { useEffect } from 'react';
import { BrandHeader } from '@/components/discovery';
import AirdropCalendar from '@/components/airdrop-calendar';
import PublicFooter from '@/components/public-footer';

export default function CalendarPage() {
  useEffect(() => {
    const previousTitle = document.title;
    document.title = 'Airdrop Calendar | Airdrop Launchpad';
    const restore = [
      ['name', 'description', 'Explore approved airdrop campaign start and end dates. Filter by blockchain, campaign status and claim schedule on Airdrop Launchpad.'],
      ['property', 'og:title', 'Airdrop Calendar | Airdrop Launchpad'],
      ['property', 'og:description', 'Browse upcoming, running, inactive and completed airdrops with independent claim schedules and UTC dates.'],
      ['property', 'og:type', 'website'],
    ].map(([attribute, key, content]) => {
      const existing = document.head.querySelector<HTMLMetaElement>(`meta[${attribute}="${key}"]`);
      const element = existing ?? document.createElement('meta');
      const previousContent = element.getAttribute('content');
      element.setAttribute(attribute, key);
      element.setAttribute('content', content);
      if (!existing) document.head.append(element);
      return () => {
        if (!existing) element.remove();
        else if (previousContent === null) element.removeAttribute('content');
        else element.setAttribute('content', previousContent);
      };
    });
    return () => { document.title = previousTitle; restore.forEach((reset) => reset()); };
  }, []);
  return <div className="min-h-[100dvh] bg-background">
    <BrandHeader />
    <main className="mx-auto max-w-7xl px-5 pb-16 sm:px-8">
      <AirdropCalendar id="calendar-page" />
    </main>
    <PublicFooter />
  </div>;
}
