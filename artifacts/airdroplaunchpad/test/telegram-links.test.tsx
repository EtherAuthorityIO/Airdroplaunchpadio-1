import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import TelegramLinks from '../src/components/telegram-links';

const mocks = vi.hoisted(() => ({ footer: vi.fn() }));
vi.mock('@workspace/api-client-react', () => ({
  getGetPublicFooterSettingsQueryKey: () => ['footer'],
  useGetPublicFooterSettings: mocks.footer,
}));
const set = (channel: string | null, group: string | null) => mocks.footer.mockReturnValue({ data: { telegramChannelUrl: channel, telegramGroupUrl: group }, isLoading: false, isError: false });
beforeEach(() => mocks.footer.mockReset());

test('both links configured shows both options and refreshes at a lower frequency', () => {
  set('https://t.me/al_channel', 'https://t.me/al_group');
  render(<TelegramLinks variant="button" scope="cta" />);
  expect(mocks.footer).toHaveBeenCalledWith(expect.objectContaining({ query: expect.objectContaining({ staleTime: 30000, refetchInterval: 60000 }) }));
  fireEvent.click(screen.getByTestId('button-cta-telegram'));
  expect(screen.getByTestId('link-cta-telegram-channel')).toHaveAttribute('href', 'https://t.me/al_channel');
  expect(screen.getByTestId('link-cta-telegram-group')).toHaveAttribute('href', 'https://t.me/al_group');
});

test('only one link shows only that option', () => {
  set('https://t.me/al_channel', null);
  render(<TelegramLinks scope="home-header" />);
  fireEvent.click(screen.getByTestId('button-home-header-telegram'));
  expect(screen.getByTestId('link-home-header-telegram-channel')).toBeInTheDocument();
  expect(screen.queryByTestId('link-home-header-telegram-group')).not.toBeInTheDocument();
});

test('neither (or unsafe) links shows a disabled control with a visible reason', () => {
  set('javascript:alert(1)', null);
  render(<TelegramLinks variant="button" scope="cta" />);
  expect(screen.getByTestId('button-cta-telegram-disabled')).toBeDisabled();
  expect(screen.getByTestId('text-cta-telegram-reason')).toHaveTextContent('Telegram links are not configured.');
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
});
