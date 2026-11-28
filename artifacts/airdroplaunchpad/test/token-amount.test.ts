import { describe, expect, it } from 'vitest';
import { splitTokenAmountIntoFive } from '../src/lib/token-amount';

describe('splitTokenAmountIntoFive', () => {
  it('splits the configured referral amount equally across five levels', () => {
    expect(splitTokenAmountIntoFive('250')).toEqual({
      perLevel: '50',
      undistributedRemainder: '0',
    });
  });

  it('keeps sub-token-unit remainder undistributed', () => {
    expect(splitTokenAmountIntoFive('0.000000000000000004')).toEqual({
      perLevel: '0',
      undistributedRemainder: '0.000000000000000004',
    });
  });
});
