import { expect, test } from 'vitest';
import { signInDestination } from '../src/pages/login';

test('normal login uses the existing User sign-in without a panel chooser', () => {
  expect(signInDestination('')).toBe('/sign-in?panel=user');
  expect(signInDestination('?panel=user')).toBe('/sign-in?panel=user');
});

test('footer entries preserve Project Desk and Admin sign-in destinations', () => {
  expect(signInDestination('?panel=project_desk')).toBe('/sign-in?panel=project_desk');
  expect(signInDestination('?panel=admin')).toBe('/sign-in?panel=admin');
});

test('unrecognized panel query values cannot select a destination', () => {
  expect(signInDestination('?panel=anything-else')).toBe('/sign-in?panel=user');
});
