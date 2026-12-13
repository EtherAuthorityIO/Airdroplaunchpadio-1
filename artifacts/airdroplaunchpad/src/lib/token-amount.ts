const TOKEN_SCALE = 10n ** 18n;
const TOKEN_AMOUNT_PATTERN = /^\d+(?:\.\d{1,18})?$/;

export function isValidTokenAmount(value: string): boolean {
  return TOKEN_AMOUNT_PATTERN.test(value);
}

export function sumTokenAmounts(values: readonly string[]): string {
  const total = values.reduce((sum, value) => {
    if (!isValidTokenAmount(value)) {
      throw new RangeError('Token rewards must be non-negative amounts with at most 18 decimal places.');
    }
    const [whole, fraction = ''] = value.split('.');
    return sum + BigInt(whole) * TOKEN_SCALE + BigInt(fraction.padEnd(18, '0') || '0');
  }, 0n);
  const whole = total / TOKEN_SCALE;
  const fraction = (total % TOKEN_SCALE).toString().padStart(18, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

export function multiplyTokenAmount(value: string, multiplier: number): string {
  if (!isValidTokenAmount(value) || !Number.isSafeInteger(multiplier) || multiplier < 0) {
    throw new RangeError('Token amount multiplier requires a valid amount and non-negative safe integer.');
  }
  const [whole, fraction = ''] = value.split('.');
  const units = BigInt(whole) * TOKEN_SCALE + BigInt(fraction.padEnd(18, '0') || '0');
  const result = units * BigInt(multiplier);
  const integer = result / TOKEN_SCALE;
  const decimal = (result % TOKEN_SCALE).toString().padStart(18, '0').replace(/0+$/, '');
  return decimal ? `${integer}.${decimal}` : integer.toString();
}

export function splitTokenAmountIntoFive(value: string): {
  perLevel: string;
  undistributedRemainder: string;
} {
  if (!isValidTokenAmount(value)) {
    throw new RangeError('Token rewards must be non-negative amounts with at most 18 decimal places.');
  }
  const [whole, fraction = ''] = value.split('.');
  const units = BigInt(whole) * TOKEN_SCALE + BigInt(fraction.padEnd(18, '0') || '0');
  const perLevelUnits = units / 5n;
  const remainderUnits = units % 5n;
  const format = (amount: bigint) => {
    const integer = amount / TOKEN_SCALE;
    const decimal = (amount % TOKEN_SCALE).toString().padStart(18, '0').replace(/0+$/, '');
    return decimal ? `${integer}.${decimal}` : integer.toString();
  };
  return {
    perLevel: format(perLevelUnits),
    undistributedRemainder: format(remainderUnits),
  };
}
