import { expect, test } from 'vitest';
import { render, screen } from '@testing-library/react';
import { BrandLogo, BrandMark } from '../src/components/brand-mark';

test('uses original light-background logo with accessible brand name', () => {
  render(<BrandLogo />);
  const logo = screen.getByRole('img', { name: 'Airdrop Launchpad' });
  expect(logo).toHaveAttribute('src', `${import.meta.env.BASE_URL}brand/logo-full-colour.png`);
  expect(logo).toHaveClass('min-w-[120px]', 'h-auto', 'object-contain');
});

test('uses the original reversed variant for dark backgrounds', () => {
  render(<BrandLogo reversed />);
  expect(screen.getByRole('img')).toHaveAttribute('src', `${import.meta.env.BASE_URL}brand/logo-reversed.png`);
});

test('compact symbol is decorative rather than a duplicated accessible label', () => {
  const { container } = render(<BrandMark />);
  expect(container.querySelector('img')).toHaveAttribute('src', `${import.meta.env.BASE_URL}brand/symbol.png`);
  expect(screen.queryByRole('img')).not.toBeInTheDocument();
});
