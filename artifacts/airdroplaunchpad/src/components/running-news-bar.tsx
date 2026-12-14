import { useEffect, useRef, useState } from 'react';
import { useListPublicRunningNews, getListPublicRunningNewsQueryKey } from '@workspace/api-client-react';
import { Copy, ExternalLink, Radio, RotateCw } from 'lucide-react';
import { safeErrorDetails } from '@/lib/error-feedback';

const WELCOME = 'Welcome to Airdrop Launchpad – Explore verified projects and community opportunities!';

export default function RunningNewsBar() {
  const [copied, setCopied] = useState(false);
  const [nearViewport, setNearViewport] = useState(() => typeof IntersectionObserver === 'undefined');
  const [pageVisible, setPageVisible] = useState(() => typeof document === 'undefined' || document.visibilityState !== 'hidden');
  const sectionRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const element = sectionRef.current;
    if (!element || typeof IntersectionObserver === 'undefined') {
      setNearViewport(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      setNearViewport(entry.isIntersecting);
    }, { rootMargin: '240px 0px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const updateVisibility = () => setPageVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', updateVisibility);
    updateVisibility();
    return () => document.removeEventListener('visibilitychange', updateVisibility);
  }, []);
  const shouldFetch = nearViewport && pageVisible;
  const news = useListPublicRunningNews({
    query: {
      queryKey: getListPublicRunningNewsQueryKey(),
      enabled: shouldFetch,
      staleTime: 60_000,
      refetchInterval: shouldFetch ? 60_000 : false,
      refetchIntervalInBackground: false,
      refetchOnWindowFocus: true,
      meta: { suppressGlobalError: true },
    },
  });
  const items = (news.data?.items ?? []).filter((item) => item.isActive);
  const displayItems = items.length ? items : [{
    id: 'welcome',
    title: WELCOME,
    url: null,
    isActive: true,
    displayOrder: 0,
    createdAt: '',
    updatedAt: '',
  }];
  const errorDetails = news.error ? safeErrorDetails(news.error) : 'No additional error details were supplied.';
  const copyError = async () => {
    try {
      await navigator.clipboard.writeText(errorDetails);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section ref={sectionRef} aria-label="Latest platform updates" className="running-news-shell" data-testid="running-news-bar">
      <div className="running-news-label" aria-hidden="true"><Radio className="h-3.5 w-3.5" /><span>LIVE UPDATES</span></div>
      <div className="running-news-viewport">
        {news.isLoading && !news.data ? (
          <div className="running-news-loading" role="status" data-testid="status-running-news-loading"><span className="skeleton h-3 w-40 rounded-full" /><span className="skeleton h-3 w-28 rounded-full" /></div>
        ) : news.isError && !news.data ? (
          <div className="running-news-error" role="alert" data-testid="status-running-news-error">
            <p><strong>Live updates could not load.</strong> <code>{errorDetails}</code></p>
            <div className="flex shrink-0 gap-1.5">
              <button type="button" onClick={() => { setCopied(false); void news.refetch(); }} disabled={news.isFetching} className="running-news-error-button" data-testid="button-retry-running-news"><RotateCw className={`h-3 w-3 ${news.isFetching ? 'animate-spin' : ''}`} />Retry</button>
              <button type="button" onClick={() => void copyError()} className="running-news-error-button" data-testid="button-copy-running-news-error"><Copy className="h-3 w-3" />{copied ? 'Copied' : 'Copy details'}</button>
            </div>
          </div>
        ) : (
          <div className="running-news-track" data-testid="running-news-track">
            {[0, 1].map((copy) => (
              <div className="running-news-group" key={copy} aria-hidden={copy === 1}>
                {displayItems.map((item) => (
                  <div className="running-news-item" key={`${copy}-${item.id}`} data-testid={`running-news-item-${item.id}-copy-${copy}`}>
                    <span className="running-news-dot" aria-hidden="true" />
                    {item.url ? (
                      <a href={item.url} target="_blank" rel="noopener noreferrer" className="running-news-link" tabIndex={copy === 1 ? -1 : undefined}>
                        <span>{item.title}</span><ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                      </a>
                    ) : <span className="running-news-title">{item.title}</span>}
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
