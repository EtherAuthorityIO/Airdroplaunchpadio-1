import { expect, test } from 'vitest';
import { buildDefaultInviteMessage } from '../src/components/referral-dashboard';

test('default referral invitation message includes only the referral link and no separate homepage URL', () => {
  const referralUrl = 'https://airdroplaunchpad.com/?ref=alice_crypto';
  const message = buildDefaultInviteMessage(referralUrl);
  expect(message).toBe(
    'Join me on Airdrop Launchpad! Register using my referral link: https://airdroplaunchpad.com/?ref=alice_crypto',
  );
  const urls = message.match(/https?:\/\/\S+/g) ?? [];
  expect(urls).toEqual([referralUrl]);
});
