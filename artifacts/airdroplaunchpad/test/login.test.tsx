import { expect, test } from 'vitest';
import { render, screen } from '@testing-library/react';
import { signInDestination } from '../src/pages/login';
import LoginPageForTest from '../src/pages/login';

test('bare login offers all three approved panel destinations', () => {
  window.history.replaceState({}, '', '/login');
  render(<LoginPageForTest />);
  expect(screen.getByRole('heading', { name: 'Choose your panel' })).toBeInTheDocument();
  expect(screen.getByTestId('link-panel-user')).toHaveAttribute('href', '/sign-in?panel=user');
  expect(screen.getByTestId('link-panel-project_desk')).toHaveAttribute('href', '/sign-in?panel=project_desk');
  expect(screen.getByTestId('link-panel-admin')).toHaveAttribute('href', '/sign-in?panel=admin');
});

test('explicit panel destinations continue directly to their sign-in form', () => {
  expect(signInDestination('?panel=user')).toBe('/sign-in?panel=user');
  expect(signInDestination('?panel=project_desk')).toBe('/sign-in?panel=project_desk');
  expect(signInDestination('?panel=admin')).toBe('/sign-in?panel=admin');
});

test('missing or unrecognized panel query values show the chooser', () => {
  expect(signInDestination('')).toBeNull();
  expect(signInDestination('?panel=anything-else')).toBeNull();
});
