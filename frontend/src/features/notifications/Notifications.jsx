import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import {
  Bell,
  Check,
  CheckCheck,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Lock,
  RotateCcw,
  Trash2,
  UserPlus,
  XCircle,
  Info,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
} from 'lucide-react';
import { notificationsApi } from '../../api/endpoints.js';
import { getFriendlyErrorMessage } from '../../lib/errors.js';
import { formatDateTime } from '../../lib/formatters.js';
import { Button, EmptyState, ErrorState, Skeleton } from '../../components/shared.jsx';

export const NOTIFICATION_META = {
  ASSIGNMENT: {
    label: 'Assignment',
    Icon: UserPlus,
    badgeClass: 'bg-blue-100 text-blue-700',
  },
  REASSIGNMENT: {
    label: 'Reassignment',
    Icon: UserPlus,
    badgeClass: 'bg-indigo-100 text-indigo-700',
  },
  SUBMITTED: {
    label: 'Submitted',
    Icon: ClipboardCheck,
    badgeClass: 'bg-amber-100 text-amber-700',
  },
  APPROVED: {
    label: 'Approved',
    Icon: CheckCircle2,
    badgeClass: 'bg-emerald-100 text-emerald-700',
  },
  REJECTED: {
    label: 'Rejected',
    Icon: XCircle,
    badgeClass: 'bg-red-100 text-red-700',
  },
  REOPENED: {
    label: 'Reopened',
    Icon: RotateCcw,
    badgeClass: 'bg-purple-100 text-purple-700',
  },
  PERIOD_CLOSED: {
    label: 'Period Closed',
    Icon: Lock,
    badgeClass: 'bg-gray-200 text-gray-700',
  },
  REMINDER: {
    label: 'Reminder',
    Icon: Clock,
    badgeClass: 'bg-orange-100 text-orange-700',
  },
  SYSTEM: {
    label: 'System',
    Icon: Info,
    badgeClass: 'bg-gray-100 text-gray-700',
  },
};

export function formatRelativeTime(value) {
  if (!value) return '';
  const diffMs = Date.now() - new Date(value).getTime();
  if (Number.isNaN(diffMs)) return '';
  const diffSec = Math.floor(diffMs / 1000);
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return formatDateTime(value);
}

/** Header bell icon with unread count badge and live dropdown popover */
export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const containerRef = useRef(null);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { data: unreadData } = useQuery({
    queryKey: ['notifications', 'unread-count'],
    queryFn: () => notificationsApi.unreadCount(),
    refetchInterval: 30_000,
    staleTime: 10_000,
  });

  const unreadCount = unreadData?.unread_count || 0;

  const {
    data: listRes,
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ['notifications', 'popover'],
    queryFn: () => notificationsApi.list({ limit: 8 }),
    enabled: open,
    staleTime: 5_000,
  });

  const items = listRes?.data || [];

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['notifications'] });
  };

  const markReadMutation = useMutation({
    mutationFn: (id) => notificationsApi.markRead(id),
    onSuccess: invalidateAll,
  });

  const markAllMutation = useMutation({
    mutationFn: () => notificationsApi.markAllRead(),
    onSuccess: invalidateAll,
  });

  useEffect(() => {
    if (!open) return undefined;
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const handleOpenItem = async (item) => {
    if (!item.is_read) {
      try {
        await markReadMutation.mutateAsync(item.id);
      } catch {
        // Navigate even if marking read fails transiently
      }
    }
    setOpen(false);
    if (item.link) {
      navigate(item.link);
    } else {
      navigate('/notifications');
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="relative inline-flex items-center justify-center p-2 rounded-input text-ink-900 hover:bg-surface-muted transition-colors"
        aria-label={
          unreadCount > 0
            ? `Notifications (${unreadCount} unread)`
            : 'Notifications'
        }
        aria-expanded={open}
        aria-haspopup="menu"
      >
        <Bell className="w-4 h-4 sm:w-5 sm:h-5 text-ink-900" aria-hidden="true" />
        {unreadCount > 0 ? (
          <span
            data-testid="notification-badge"
            className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-brand-600 text-white text-[10px] font-bold flex items-center justify-center leading-none"
          >
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        ) : null}
      </button>

      {open ? (
        <div
          role="menu"
          aria-label="Recent notifications"
          className="fixed inset-x-3 top-16 sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:mt-2 sm:w-96 bg-surface border border-line rounded-card shadow-card z-50 overflow-hidden"
        >
          <div className="flex items-center justify-between px-4 py-3 border-b border-line bg-surface-muted">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-ink-900">Notifications</h2>
              {unreadCount > 0 ? (
                <span className="px-2 py-0.5 rounded-full bg-brand-50 text-brand-700 text-xs font-semibold">
                  {unreadCount} new
                </span>
              ) : null}
            </div>
            {unreadCount > 0 ? (
              <button
                type="button"
                onClick={() => markAllMutation.mutate()}
                disabled={markAllMutation.isPending}
                className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline disabled:opacity-50"
              >
                <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Mark all read</span>
              </button>
            ) : null}
          </div>

          <div className="max-h-96 overflow-y-auto divide-y divide-line">
            {isLoading ? (
              <div className="p-4">
                <Skeleton rows={3} />
              </div>
            ) : error ? (
              <div className="p-4">
                <ErrorState
                  message={getFriendlyErrorMessage(error)}
                  onRetry={() => refetch()}
                />
              </div>
            ) : items.length === 0 ? (
              <div className="p-8 text-center">
                <Bell className="w-8 h-8 text-ink-500 mx-auto mb-2 opacity-50" aria-hidden="true" />
                <p className="text-sm font-medium text-ink-900">You are all caught up</p>
                <p className="text-xs text-ink-500 mt-1">
                  New assignments, approvals, and deadline reminders will appear here.
                </p>
              </div>
            ) : (
              items.map((item) => {
                const meta = NOTIFICATION_META[item.type] || NOTIFICATION_META.SYSTEM;
                const Icon = meta.Icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="menuitem"
                    onClick={() => handleOpenItem(item)}
                    className={clsx(
                      'w-full text-left px-4 py-3 flex items-start gap-3 transition-colors hover:bg-surface-muted',
                      !item.is_read && 'bg-brand-50/40',
                    )}
                  >
                    <span
                      className={clsx(
                        'w-8 h-8 rounded-full flex items-center justify-center shrink-0 mt-0.5',
                        meta.badgeClass,
                      )}
                    >
                      <Icon className="w-4 h-4" aria-hidden="true" />
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <p
                          className={clsx(
                            'text-xs sm:text-sm truncate',
                            item.is_read
                              ? 'font-medium text-ink-900'
                              : 'font-semibold text-ink-900',
                          )}
                        >
                          {item.title}
                        </p>
                        {!item.is_read ? (
                          <span
                            className="w-2 h-2 rounded-full bg-brand-600 shrink-0 mt-1.5"
                            aria-label="Unread"
                          />
                        ) : null}
                      </div>
                      <p className="text-xs text-ink-500 line-clamp-2 mt-0.5">{item.message}</p>
                      <p className="text-[11px] text-ink-500 mt-1">
                        {formatRelativeTime(item.created_at)}
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          <div className="px-4 py-2.5 border-t border-line bg-surface-muted text-center">
            <Link
              to="/notifications"
              onClick={() => setOpen(false)}
              className="text-xs font-semibold text-brand-600 hover:underline"
            >
              View all notifications
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** Full notifications inbox page (`/notifications`) */
export function NotificationsPage() {
  const [readFilter, setReadFilter] = useState('all'); // all | unread | read
  const [typeFilter, setTypeFilter] = useState('');
  const [page, setPage] = useState(1);
  const queryClient = useQueryClient();

  const params = {
    page,
    limit: 20,
    ...(readFilter === 'unread' ? { is_read: 'false' } : {}),
    ...(readFilter === 'read' ? { is_read: 'true' } : {}),
    ...(typeFilter ? { type: typeFilter } : {}),
  };

  const { data: res, isLoading, error, refetch } = useQuery({
    queryKey: ['notifications', 'list', params],
    queryFn: () => notificationsApi.list(params),
  });

  const items = res?.data || [];
  const meta = res?.meta || { page: 1, total_pages: 1, total: 0, unread_count: 0 };
  const unreadCount = meta.unread_count || 0;

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['notifications'] });
  };

  const markReadMutation = useMutation({
    mutationFn: (id) => notificationsApi.markRead(id),
    onSuccess: invalidateAll,
  });

  const markAllMutation = useMutation({
    mutationFn: () => notificationsApi.markAllRead(),
    onSuccess: invalidateAll,
  });

  const deleteMutation = useMutation({
    mutationFn: (id) => notificationsApi.remove(id),
    onSuccess: invalidateAll,
  });

  const tabs = [
    { key: 'all', label: 'All' },
    { key: 'unread', label: unreadCount > 0 ? `Unread (${unreadCount})` : 'Unread' },
    { key: 'read', label: 'Read' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-ink-900 tracking-tight">Notifications</h1>
          <p className="text-sm text-ink-500 mt-1">
            Stay up to date with KPI assignments, submissions, approvals, rejections, and period reminders.
          </p>
        </div>
        <Button
          variant="secondary"
          icon={CheckCheck}
          disabled={unreadCount === 0}
          loading={markAllMutation.isPending}
          onClick={() => markAllMutation.mutate()}
        >
          Mark all as read
        </Button>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div
          className="inline-flex rounded-input border border-line bg-surface p-1 gap-1 self-start"
          role="tablist"
          aria-label="Filter notifications by read status"
        >
          {tabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={readFilter === tab.key}
              onClick={() => {
                setReadFilter(tab.key);
                setPage(1);
              }}
              className={clsx(
                'px-3 py-1.5 text-xs sm:text-sm font-medium rounded-input transition-colors',
                readFilter === tab.key
                  ? 'bg-brand-600 text-white'
                  : 'text-ink-900 hover:bg-surface-muted',
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="notification-type-filter" className="text-xs font-medium text-ink-500">
            Type:
          </label>
          <select
            id="notification-type-filter"
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value);
              setPage(1);
            }}
            className="border border-line rounded-input px-3 py-1.5 text-sm bg-surface text-ink-900"
          >
            <option value="">All types</option>
            {Object.entries(NOTIFICATION_META).map(([key, cfg]) => (
              <option key={key} value={key}>
                {cfg.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Notification list */}
      {isLoading ? (
        <Skeleton rows={5} />
      ) : error ? (
        <ErrorState message={getFriendlyErrorMessage(error)} onRetry={() => refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          title={readFilter === 'unread' ? 'No unread notifications' : 'No notifications found'}
          description={
            readFilter === 'unread'
              ? 'Everything has been read. Check back later for new ESG workflow updates.'
              : 'When KPIs are assigned, submitted, approved, rejected, or approaching deadlines, notifications will appear here.'
          }
        />
      ) : (
        <div className="bg-surface border border-line rounded-card shadow-card overflow-hidden">
          <ul className="divide-y divide-line">
            {items.map((item) => {
              const metaCfg = NOTIFICATION_META[item.type] || NOTIFICATION_META.SYSTEM;
              const Icon = metaCfg.Icon;
              return (
                <li
                  key={item.id}
                  className={clsx(
                    'p-4 sm:p-5 flex flex-col sm:flex-row sm:items-start gap-4 transition-colors',
                    !item.is_read && 'bg-brand-50/30',
                  )}
                >
                  <span
                    className={clsx(
                      'w-10 h-10 rounded-full flex items-center justify-center shrink-0',
                      metaCfg.badgeClass,
                    )}
                  >
                    <Icon className="w-5 h-5" aria-hidden="true" />
                  </span>

                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {!item.is_read ? (
                        <span
                          className="w-2 h-2 rounded-full bg-brand-600 shrink-0"
                          aria-label="Unread"
                        />
                      ) : null}
                      <h3 className="text-sm font-semibold text-ink-900">{item.title}</h3>
                      <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-surface-muted text-ink-500 border border-line">
                        {metaCfg.label}
                      </span>
                    </div>
                    <p className="text-sm text-ink-500">{item.message}</p>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-ink-500 pt-1">
                      <span>{formatDateTime(item.created_at)}</span>
                      {item.actor?.display_name ? <span>· By {item.actor.display_name}</span> : null}
                      {item.link ? (
                        <Link
                          to={item.link}
                          onClick={() => {
                            if (!item.is_read) markReadMutation.mutate(item.id);
                          }}
                          className="inline-flex items-center gap-1 font-semibold text-brand-600 hover:underline"
                        >
                          <span>Open</span>
                          <ExternalLink className="w-3 h-3" aria-hidden="true" />
                        </Link>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {!item.is_read ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        icon={Check}
                        loading={markReadMutation.isPending && markReadMutation.variables === item.id}
                        onClick={() => markReadMutation.mutate(item.id)}
                      >
                        Mark read
                      </Button>
                    ) : null}
                    <Button
                      variant="ghost"
                      size="sm"
                      icon={Trash2}
                      aria-label={`Delete notification ${item.title}`}
                      loading={deleteMutation.isPending && deleteMutation.variables === item.id}
                      onClick={() => deleteMutation.mutate(item.id)}
                    >
                      Delete
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>

          {meta.total_pages > 1 ? (
            <div className="flex items-center justify-between px-4 py-3 border-t border-line bg-surface-muted text-xs text-ink-500">
              <span>
                Page {meta.page} of {meta.total_pages} ({meta.total} total)
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={meta.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  icon={ChevronLeft}
                >
                  Prev
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={meta.page >= meta.total_pages}
                  onClick={() => setPage((p) => p + 1)}
                  icon={ChevronRight}
                >
                  Next
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
