import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';

export function createFeedbackQueryClient(): QueryClient {
  return new QueryClient({
    queryCache: new QueryCache({
      onError: (error, query) => {
        if (query.meta?.suppressGlobalError === true) return;
        window.dispatchEvent(new CustomEvent('airdrop-launchpad:action-error', {
          detail: {
            error,
            key: `query:${JSON.stringify(query.queryKey)}`,
            retry: () => query.fetch(),
          },
        }));
      },
      onSuccess: (_data, query) => {
        window.dispatchEvent(new CustomEvent('airdrop-launchpad:action-recovered', {
          detail: { key: `query:${JSON.stringify(query.queryKey)}` },
        }));
      },
    }),
    mutationCache: new MutationCache({
      onError: (error, _variables, _context, mutation) => {
        if (mutation.options.meta?.suppressGlobalError === true) return;
        window.dispatchEvent(new CustomEvent('airdrop-launchpad:action-error', {
          detail: { error, key: `mutation:${JSON.stringify(mutation.options.mutationKey ?? [])}` },
        }));
      },
      onSuccess: (_data, _variables, _context, mutation) => {
        if (mutation.options.meta?.suppressGlobalError === true) return;
        window.dispatchEvent(new CustomEvent('airdrop-launchpad:action-recovered', {
          detail: { key: `mutation:${JSON.stringify(mutation.options.mutationKey ?? [])}` },
        }));
      },
    }),
  });
}
