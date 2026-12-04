import { afterEach, expect, test } from 'vitest';
import { createFeedbackQueryClient } from '../src/lib/query-client';

const errors: CustomEvent<{ error: unknown; key?: string; retry?: () => Promise<unknown> }>[] = [];
const recovered: CustomEvent<{ key?: string }>[] = [];
const onError = (event: Event) => errors.push(event as CustomEvent<{ error: unknown; key?: string; retry?: () => Promise<unknown> }>);
const onRecovered = (event: Event) => recovered.push(event as CustomEvent<{ key?: string }>);

afterEach(() => {
  window.removeEventListener('airdrop-launchpad:action-error', onError);
  window.removeEventListener('airdrop-launchpad:action-recovered', onRecovered);
  errors.length = 0;
  recovered.length = 0;
});

test('query errors publish safe detail and a retry path, then clear on success', async () => {
  window.addEventListener('airdrop-launchpad:action-error', onError);
  window.addEventListener('airdrop-launchpad:action-recovered', onRecovered);
  const client = createFeedbackQueryClient();
  const queryKey = ['test', 'query-error'];

  await expect(client.fetchQuery({
    queryKey,
    queryFn: async () => { throw new Error('Query service unavailable'); },
    retry: false,
  })).rejects.toThrow('Query service unavailable');
  expect(errors).toHaveLength(1);
  expect(errors[0].detail.error).toBeInstanceOf(Error);
  expect(errors[0].detail.retry).toEqual(expect.any(Function));

  await client.fetchQuery({ queryKey, queryFn: async () => ({ ok: true }), retry: false });
  expect(recovered).toHaveLength(1);
  expect(recovered[0].detail.key).toBe(errors[0].detail.key);
  client.clear();
});

test('mutation failures publish errors unless the mutation is privacy-suppressed', async () => {
  window.addEventListener('airdrop-launchpad:action-error', onError);
  const client = createFeedbackQueryClient();
  const ordinary = client.getMutationCache().build(client, {
    mutationKey: ['test', 'mutation-error'],
    mutationFn: async () => { throw new Error('Update failed'); },
  });
  await expect(ordinary.execute(undefined)).rejects.toThrow('Update failed');
  expect(errors).toHaveLength(1);
  expect(errors[0].detail.key).toBe('mutation:["test","mutation-error"]');

  const privateMutation = client.getMutationCache().build(client, {
    mutationKey: ['test', 'private-mutation'],
    meta: { suppressGlobalError: true },
    mutationFn: async () => { throw new Error('Private auth detail'); },
  });
  await expect(privateMutation.execute(undefined)).rejects.toThrow('Private auth detail');
  expect(errors).toHaveLength(1);
  client.clear();
});
