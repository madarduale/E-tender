import { useEffect, useMemo, useState } from 'react';
import { Bell, Search } from 'lucide-react';
import { fetchNotifications, markNotificationsRead } from '../api';
import PaginationBar from '../components/PaginationBar';
import { formatDate, formatRelativeTime, matchesDateTimeRange } from '../utils';
import { FORM_CONTROL_CLASS } from '../ui';

export default function NotificationsPage() {
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [notifications, setNotifications] = useState([]);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [eventTypeFilter, setEventTypeFilter] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(8);

  useEffect(() => {
    let active = true;
    async function loadNotifications() {
      setLoading(true);
      setMessage('');
      try {
        const payload = await fetchNotifications();
        if (active) {
          setNotifications(payload || []);
        }
      } catch (error) {
        if (active) {
          setMessage(error.message || 'Unable to load notifications.');
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }
    loadNotifications();
    return () => {
      active = false;
    };
  }, []);

  const eventTypes = useMemo(
    () => [...new Set(notifications.map((notification) => notification.event_type).filter(Boolean))],
    [notifications],
  );

  const filteredNotifications = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return notifications.filter((notification) => {
      const notificationTime = notification.sent_at || notification.scheduled_for || notification.created_at;
      const matchesQuery = !needle
        || notification.message?.toLowerCase().includes(needle)
        || notification.event_type?.toLowerCase().includes(needle)
        || notification.channel?.toLowerCase().includes(needle);
      const matchesStatus = statusFilter === 'all'
        || (statusFilter === 'read' ? notification.is_read : !notification.is_read);
      const matchesEventType = eventTypeFilter === 'all' || notification.event_type === eventTypeFilter;
      const matchesDate = (!dateFrom && !dateTo) || matchesDateTimeRange(notificationTime, dateFrom, dateTo);
      return matchesQuery && matchesStatus && matchesEventType && matchesDate;
    });
  }, [dateFrom, dateTo, eventTypeFilter, notifications, query, statusFilter]);

  useEffect(() => {
    setPage(1);
  }, [query, statusFilter, eventTypeFilter, dateFrom, dateTo, pageSize]);

  const totalPages = Math.max(Math.ceil(filteredNotifications.length / pageSize), 1);

  useEffect(() => {
    if (page > totalPages) {
      setPage(totalPages);
    }
  }, [page, totalPages]);

  const paginatedNotifications = useMemo(() => {
    const startIndex = (page - 1) * pageSize;
    return filteredNotifications.slice(startIndex, startIndex + pageSize);
  }, [filteredNotifications, page, pageSize]);

  async function handleRead(notification) {
    if (notification.is_read) {
      return;
    }
    try {
      await markNotificationsRead(notification.id);
      setNotifications((prev) =>
        prev.map((item) =>
          item.id === notification.id ? { ...item, is_read: true, read_at: new Date().toISOString() } : item,
        ),
      );
      window.dispatchEvent(new CustomEvent('notifications:changed'));
    } catch {
      // Reading a notification should never block browsing the list.
    }
  }

  if (loading) {
    return <LoadingPanel label="Loading notifications" />;
  }

  return (
    <div className="space-y-6">
      <section className="flex items-center justify-between rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-[#E30613]">Notifications</p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-950">Workflow updates</h1>
        </div>
        <Bell className="text-[#E30613]" size={22} />
      </section>

      {message ? (
        <div className="rounded-lg border border-red-200 bg-white px-4 py-3 text-sm font-medium text-[#E30613]">
          {message}
        </div>
      ) : null}

      <section className="grid gap-4 rounded-[1.5rem] border border-slate-200 bg-white p-4 shadow-sm md:grid-cols-2 xl:grid-cols-[minmax(0,1.2fr)_220px_220px_minmax(0,1fr)_minmax(0,1fr)]">
        <label className="relative">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="w-full rounded-2xl border border-slate-200 bg-white py-3 pl-11 pr-4 text-sm outline-none transition focus:border-[#E30613]"
            placeholder="Search message, event type, or channel"
          />
        </label>
        <select
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
          className={FORM_CONTROL_CLASS}
        >
          <option value="all">All statuses</option>
          <option value="unread">Unread</option>
          <option value="read">Read</option>
        </select>
        <select
          value={eventTypeFilter}
          onChange={(event) => setEventTypeFilter(event.target.value)}
          className={FORM_CONTROL_CLASS}
        >
          <option value="all">All event types</option>
          {eventTypes.map((eventType) => (
            <option key={eventType} value={eventType}>
              {eventType.replace(/_/g, ' ')}
            </option>
          ))}
        </select>
        <label className="block">
          <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">From</span>
          <input
            type="datetime-local"
            value={dateFrom}
            onChange={(event) => setDateFrom(event.target.value)}
            className={FORM_CONTROL_CLASS}
          />
        </label>
        <label className="block">
          <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">To</span>
          <input
            type="datetime-local"
            value={dateTo}
            onChange={(event) => setDateTo(event.target.value)}
            className={FORM_CONTROL_CLASS}
          />
        </label>
      </section>

      <PaginationBar
        page={page}
        totalPages={totalPages}
        totalItems={filteredNotifications.length}
        itemLabel={`notification${filteredNotifications.length === 1 ? '' : 's'}`}
        pageSize={pageSize}
        pageSizeOptions={[5, 8, 12, 20]}
        onPageSizeChange={setPageSize}
        onPrevious={() => setPage((prev) => Math.max(prev - 1, 1))}
        onNext={() => setPage((prev) => Math.min(prev + 1, totalPages))}
      />

      <section className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
        <div className="space-y-3">
          {paginatedNotifications.length ? (
            paginatedNotifications.map((notification) => {
              const notificationTime = notification.sent_at || notification.scheduled_for || notification.created_at;
              return (
                <button
                  key={notification.id}
                  type="button"
                  onClick={() => handleRead(notification)}
                  className={`block w-full rounded-lg border px-4 py-3 text-left transition hover:border-[#E30613] ${
                    notification.is_read ? 'border-slate-200 bg-white' : 'border-red-200 bg-red-50'
                  }`}
                >
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[10px] font-medium uppercase tracking-[0.16em] text-slate-700">
                        {(notification.event_type || 'workflow').replace(/_/g, ' ')}
                      </span>
                      <span className="rounded-full bg-slate-100 px-3 py-1 text-[10px] font-medium uppercase tracking-[0.16em] text-slate-600">
                        {notification.is_read ? 'Read' : 'Unread'}
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="block text-xs text-slate-500">
                        {formatRelativeTime(notificationTime)}
                      </span>
                      <span className="mt-1 block text-[11px] uppercase tracking-[0.16em] text-slate-400">
                        {formatDate(notificationTime)}
                      </span>
                    </div>
                  </div>
                  <p className="mt-2 text-sm text-slate-700">{notification.message}</p>
                </button>
              );
            })
          ) : (
            <p className="rounded-lg border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-500">
              No notifications match the current filters.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}

function LoadingPanel({ label }) {
  return (
    <div className="flex min-h-[50vh] items-center justify-center">
      <div className="text-center">
        <div className="mx-auto mb-4 h-12 w-12 animate-spin rounded-full border-4 border-[#E30613] border-t-transparent" />
        <p className="text-sm font-semibold uppercase tracking-[0.24em] text-slate-500">{label}</p>
      </div>
    </div>
  );
}
