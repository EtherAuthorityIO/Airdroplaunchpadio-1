import { test, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Router } from 'wouter';
import LoginPage from '../src/pages/login';

test('shows exactly the three panels and routes the selected panel to authentication', () => {
  const onSelectPanel = vi.fn();
  render(
    <Router>
      <LoginPage onSelectPanel={onSelectPanel} />
    </Router>,
  );

  const choices = screen.getAllByRole('button');
  expect(choices).toHaveLength(3);
  expect(screen.getByRole('heading', { name: 'Choose your destination' })).toBeVisible();
  expect(screen.getByTestId('button-panel-user')).toHaveTextContent('User Panel');
  expect(screen.getByTestId('button-panel-owner')).toHaveTextContent('Project Desk');
  expect(screen.getByTestId('button-panel-admin')).toHaveTextContent('Admin Panel');
  expect(screen.getByTestId('link-brand-home')).toHaveTextContent('Airdrop Launchpad');
  expect(screen.queryByText(/Drop\s*Connect/i)).not.toBeInTheDocument();

  fireEvent.click(screen.getByTestId('button-panel-admin'));
  expect(onSelectPanel).toHaveBeenCalledExactlyOnceWith('admin');
  expect(screen.getByTestId('button-panel-admin')).toHaveAttribute('aria-pressed', 'true');
});

test('preserves the preferred Project Desk choice from the footer entry', () => {
  const onSelectPanel = vi.fn();
  render(
    <Router>
      <LoginPage preferredPanel="owner" onSelectPanel={onSelectPanel} />
    </Router>,
  );

  expect(screen.getByTestId('button-panel-owner')).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(screen.getByTestId('button-panel-owner'));
  expect(onSelectPanel).toHaveBeenCalledExactlyOnceWith('owner');
});
