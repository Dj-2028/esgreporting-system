import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, test, vi, beforeEach } from 'vitest';
import {
  NotificationBell,
  NotificationsPage,
  formatRelativeTime,
} from '../../src/features/notifications/Notifications.jsx';
import { notificationsApi } from '../../src/api/endpoints.js';

vi.mock('../../src/api/endpoints.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    notificationsApi: {
      list: vi.fn(),
      unreadCount: vi.fn(),
      markRead: vi.fn(),
      markAllRead: vi.fn(),
      remove: vi.fn(),
    },
  };
});

function renderWithProviders(ui) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

const sampleNotifications = [
  {
    id: 'n1',
    type: 'SUBMITTED',
    title: 'Ready for approval: ENV-01',
    message: 'Ravi Owner submitted ENV-01 Scope 1 Emissions for your review.',
    link: '/records/r1',
    is_read: false,
    created_at: new Date().toISOString(),
    actor: { id: 'u-ravi', display_name: 'Ravi Owner' },
  },
  {
    id: 'n2',
    type: 'APPROVED',
    title: 'Approved: SOC-01',
    message: 'Meera Approver approved SOC-01 Lost-time injury rate.',
    link: '/records/r2',
    is_read: true,
    created_at: new Date(Date.now() - 3600_000).toISOString(),
    actor: { id: 'u-meera', display_name: 'Meera Approver' },
  },
];

describe('Notifications UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    notificationsApi.unreadCount.mockResolvedValue({ unread_count: 1 });
    notificationsApi.list.mockResolvedValue({
      data: sampleNotifications,
      meta: { page: 1, limit: 20, total: 2, total_pages: 1, unread_count: 1 },
    });
    notificationsApi.markRead.mockResolvedValue({ ...sampleNotifications[0], is_read: true });
    notificationsApi.markAllRead.mockResolvedValue({ modified_count: 1 });
    notificationsApi.remove.mockResolvedValue({});
  });

  test('formatRelativeTime formats recent timestamps', () => {
    expect(formatRelativeTime(new Date().toISOString())).toBe('Just now');
    expect(formatRelativeTime(new Date(Date.now() - 5 * 60_000).toISOString())).toBe('5m ago');
    expect(formatRelativeTime(new Date(Date.now() - 2 * 3600_000).toISOString())).toBe('2h ago');
  });

  test('NotificationBell shows badge, opens popover, and marks all read', async () => {
    renderWithProviders(<NotificationBell />);

    expect(await screen.findByTestId('notification-badge')).toHaveTextContent('1');

    fireEvent.click(screen.getByRole('button', { name: /Notifications/i }));

    expect(await screen.findByText('Ready for approval: ENV-01')).toBeInTheDocument();
    expect(screen.getByText('Approved: SOC-01')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Mark all read/i }));
    await waitFor(() => {
      expect(notificationsApi.markAllRead).toHaveBeenCalledTimes(1);
    });
  });

  test('NotificationsPage lists items, filters unread, marks read, and deletes', async () => {
    renderWithProviders(<NotificationsPage />);

    expect(await screen.findByRole('heading', { name: 'Notifications' })).toBeInTheDocument();
    expect(await screen.findByText('Ready for approval: ENV-01')).toBeInTheDocument();

    // Mark single read
    fireEvent.click(screen.getByRole('button', { name: /Mark read/i }));
    await waitFor(() => {
      expect(notificationsApi.markRead).toHaveBeenCalledWith('n1');
    });

    // Switch to Unread tab
    fireEvent.click(screen.getByRole('tab', { name: /Unread/i }));
    await waitFor(() => {
      expect(notificationsApi.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ is_read: 'false', page: 1 }),
      );
    });

    // Delete notification
    fireEvent.click(
      await screen.findByRole('button', {
        name: /Delete notification Ready for approval: ENV-01/i,
      }),
    );
    await waitFor(() => {
      expect(notificationsApi.remove).toHaveBeenCalledWith('n1');
    });
  });
});
