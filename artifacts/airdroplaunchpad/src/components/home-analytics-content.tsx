import { HeroAnalyticsCard, PublicMetricBand, type RangeDays } from './platform-analytics';

export default function HomeAnalyticsContent({ days, onDaysChange }: { days: RangeDays; onDaysChange: (days: RangeDays) => void }) {
  return <>
    <HeroAnalyticsCard days={days} onDaysChange={onDaysChange} />
    <div className="relative mx-auto max-w-7xl px-5 pb-10 pt-4 sm:px-8 lg:pb-12" data-testid="home-metric-band">
      <PublicMetricBand days={days} />
    </div>
  </>;
}
