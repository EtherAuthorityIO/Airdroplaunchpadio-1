import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import SupportInbox from '../src/components/support-inbox';

const mocks = vi.hoisted(() => ({
  invalidateQueries: vi.fn(),
  create: vi.fn(),
  post: vi.fn(),
  status: vi.fn(),
  thread: {
    id: '7fae87a2-f31d-4c9c-8b17-808dd5a12154',
    createdBy: 'member-1',
    createdByEmail: 'member@example.test',
    category: 'project',
    subject: 'Campaign contract question',
    projectId: '12c3106f-229d-4ad8-ae4f-2b36cb3f4558',
    campaignId: '40d6df04-e8a7-4951-a7cc-0a95c05201cb',
    projectName: 'Example Project',
    campaignName: 'Launch Campaign',
    status: 'open',
    lastMessageAt: '2026-11-29T12:00:00.000Z',
    createdAt: '2026-11-29T12:00:00.000Z',
    updatedAt: '2026-11-29T12:00:00.000Z',
  },
}));

vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: mocks.invalidateQueries }),
}));

vi.mock('@workspace/api-client-react', () => ({
  getListSupportConversationsQueryKey: () => ['support-conversations'],
  getListSupportMessagesQueryKey: (id: string) => ['support-messages', id],
  useListSupportConversations: () => ({
    data: { items: [mocks.thread] },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useListSupportMessages: () => ({
    data: {
      conversation: mocks.thread,
      items: [{
        id: '1f0cf13f-5941-4780-8304-ec3e493d8b9f',
        conversationId: mocks.thread.id,
        senderUserId: 'member-1',
        senderEmail: 'member@example.test',
        senderRole: 'project_owner',
        body: 'Can you confirm the campaign contract attachment?',
        createdAt: '2026-11-29T12:00:00.000Z',
      }],
    },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useCreateSupportConversation: () => ({ mutateAsync: mocks.create, isPending: false }),
  usePostSupportMessage: () => ({ mutateAsync: mocks.post, isPending: false }),
  useUpdateSupportConversationStatus: () => ({ mutateAsync: mocks.status, isPending: false }),
}));

beforeEach(() => {
  mocks.invalidateQueries.mockReset();
  mocks.create.mockReset().mockResolvedValue(mocks.thread);
  mocks.post.mockReset().mockResolvedValue({});
  mocks.status.mockReset().mockResolvedValue({ ...mocks.thread, status: 'resolved' });
});

test('project owners can attach a support conversation to their current project and campaign', async () => {
  render(<SupportInbox projectContext={{
    projectId: mocks.thread.projectId!,
    projectName: 'Example Project',
    campaigns: [{ id: mocks.thread.campaignId!, name: 'Launch Campaign' }],
  }} />);
  fireEvent.click(screen.getByTestId('button-new-support-conversation'));
  fireEvent.change(screen.getByTestId('select-support-category'), { target: { value: 'project' } });
  fireEvent.change(screen.getByTestId('select-support-campaign'), { target: { value: mocks.thread.campaignId } });
  fireEvent.change(screen.getByTestId('input-support-subject'), { target: { value: 'Contract setup question' } });
  fireEvent.change(screen.getByTestId('input-support-message'), { target: { value: 'How can I attach the campaign contract?' } });
  fireEvent.click(screen.getByTestId('button-send-support'));
  await vi.waitFor(() => expect(mocks.create).toHaveBeenCalledWith({
    data: {
      category: 'project',
      subject: 'Contract setup question',
      body: 'How can I attach the campaign contract?',
      projectId: mocks.thread.projectId,
      campaignId: mocks.thread.campaignId,
    },
  }));
});

test('chat entry opens a private thread and offers all requested query categories', () => {
  render(<SupportInbox startInCompose initialMode="chat" />);
  expect(screen.getByTestId('input-support-subject')).toHaveValue('Live chat');
  const category = screen.getByTestId('select-support-category');
  expect(category).toHaveDisplayValue('Airdrop participation');
  expect(category.querySelectorAll('option')).toHaveLength(4);
  expect(Array.from(category.querySelectorAll('option')).map((option) => option.textContent)).toEqual([
    'Airdrop participation', 'Referral rewards', 'Project listing', 'Other',
  ]);
});

test('Admin can review history, reply to a request, and resolve it', async () => {
  render(<SupportInbox admin />);
  fireEvent.click(screen.getByTestId(`button-support-thread-${mocks.thread.id}`));
  expect(screen.getByText('Can you confirm the campaign contract attachment?')).toBeVisible();
  fireEvent.change(screen.getByTestId('input-support-reply'), { target: { value: 'We received your campaign question.' } });
  fireEvent.click(screen.getByTestId('button-reply-support'));
  await vi.waitFor(() => expect(mocks.post).toHaveBeenCalledWith({
    conversationId: mocks.thread.id,
    data: { body: 'We received your campaign question.' },
  }));
  fireEvent.click(screen.getByTestId('button-toggle-support-status'));
  await vi.waitFor(() => expect(mocks.status).toHaveBeenCalledWith({
    conversationId: mocks.thread.id,
    data: { status: 'resolved' },
  }));
});
