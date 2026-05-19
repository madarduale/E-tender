import { useEffect, useMemo, useState } from 'react';
import {
  BadgeCheck,
  BarChart3,
  Bell,
  CalendarClock,
  ClipboardCheck,
  ClipboardList,
  FileCheck2,
  FileX2,
  LineChart,
  TrendingUp,
  Trophy,
  UserCog,
  Users,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { fetchDashboardOverview, fetchNotifications, fetchTenders, markNotificationsRead } from '../api';
import { formatRelativeTime } from '../utils';

const SUMMARY_CARDS = [
  { key: 'review_tenders', label: 'Review', to: '/tenders?status=review', icon: ClipboardCheck },
  { key: 'active_tenders', label: 'Active', to: '/tenders?status=active', icon: ClipboardList },
  { key: 'upcoming_closing', label: 'Upcoming Closing', to: '/tenders?closing=upcoming', icon: CalendarClock },
  { key: 'cancelled_tenders', label: 'Cancelled', to: '/tenders?status=cancelled', icon: FileX2 },
  { key: 'evaluation_tenders', label: 'Evaluation', to: '/evaluations', icon: FileCheck2 },
  { key: 'awarded_tenders', label: 'Awarded', to: '/tenders?status=awarded', icon: Trophy },
  { key: 'suppliers', label: 'Suppliers', to: '/supplier/performance', icon: Users },
  { key: 'users', label: 'Users', to: '/admin/users', icon: UserCog },
];

export default function DashboardPage({ currentUser }) {
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [overview, setOverview] = useState(null);
  const [notifications, setNotifications] = useState([]);
  const [tenders, setTenders] = useState([]);

  useEffect(() => {
    let active = true;

    async function loadData() {
      setLoading(true);
      setMessage('');

      try {
        const [overviewPayload, notificationPayload, tenderPayload] = await Promise.all([
          fetchDashboardOverview(),
          fetchNotifications(),
          fetchTenders(),
        ]);

        if (!active) {
          return;
        }

        setOverview(overviewPayload || null);
        setNotifications(notificationPayload || []);
        setTenders(tenderPayload || []);
      } catch (error) {
        if (active) {
          setMessage(error.message || 'Unable to load dashboard.');
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    loadData();
    return () => {
      active = false;
    };
  }, []);

  const stats = overview?.stats || {};
  const reports = overview?.reports || {};
  const topTenders = overview?.top_tenders || [];
  const dashboardAlerts = overview?.notifications || [];
  const unreadCount = notifications.filter((item) => !item.is_read).length;
  const combinedNotifications = useMemo(() => [
    ...dashboardAlerts.map((item, index) => ({
      id: `overview-${index}`,
      title: item.kind?.replace(/_/g, ' ') || 'Workflow',
      message: item.message,
      timestamp: item.timestamp,
      isRead: true,
    })),
    ...notifications.map((item) => ({
      id: `event-${item.id}`,
      notificationId: item.id,
      title: item.event_type?.replace(/_/g, ' ') || 'Notification',
      message: item.message,
      timestamp: item.sent_at || item.scheduled_for || item.created_at,
      isRead: item.is_read,
    })),
  ].slice(0, 10), [dashboardAlerts, notifications]);

  async function handleNotificationClick(item) {
    if (!item.notificationId || item.isRead) {
      return;
    }
    try {
      await markNotificationsRead(item.notificationId);
      setNotifications((prev) =>
        prev.map((entry) =>
          entry.id === item.notificationId
            ? { ...entry, is_read: true, read_at: new Date().toISOString() }
            : entry,
        ),
      );
      window.dispatchEvent(new CustomEvent('notifications:changed'));
    } catch {
      // Notification read state is cosmetic; keep the dashboard responsive.
    }
  }

  if (loading) {
    return <LoadingPanel label="Loading dashboard" />;
  }

  const dashboardProps = {
    combinedNotifications,
    currentUser,
    handleNotificationClick,
    reports,
    stats,
    tenders,
    topTenders,
    unreadCount,
  };

  if (currentUser?.role === 'committee_member') {
    return <CommitteeDashboard {...dashboardProps} />;
  }

  if (['source_leader', 'procurement_officer'].includes(currentUser?.role)) {
    return <ManagerDashboard {...dashboardProps} />;
  }

  return <AdminDashboard {...dashboardProps} message={message} />;
}

function AdminDashboard({ combinedNotifications, handleNotificationClick, message, reports, stats, topTenders, unreadCount }) {
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-[#E30613]">Admin Dashboard</p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-950">Operations overview</h1>
        </div>
        <Link
          to="/tenders"
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#E30613] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#B30510]"
        >
          <ClipboardList size={16} />
          Tenders
        </Link>
      </div>

      {message ? (
        <div className="rounded-lg border border-red-200 bg-white px-4 py-3 text-sm font-medium text-[#E30613]">
          {message}
        </div>
      ) : null}

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {SUMMARY_CARDS.map((card) => {
          const Icon = card.icon;
          return (
            <Link
              key={card.key}
              to={card.to}
              className="group rounded-lg border border-slate-200 bg-white p-5 text-center shadow-sm transition hover:-translate-y-0.5 hover:border-[#E30613] hover:shadow-md"
              title={`Open ${card.label}`}
            >
              <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-red-50 text-[#E30613] transition group-hover:bg-[#E30613] group-hover:text-white">
                <Icon size={19} />
              </div>
              <p className="text-3xl font-semibold tracking-tight text-slate-950">{stats[card.key] || 0}</p>
              <p className="mt-1 text-xs font-medium uppercase tracking-[0.18em] text-slate-500">{card.label}</p>
            </Link>
          );
        })}
      </section>

      <section className="grid gap-4 md:grid-cols-2">
        <QuickAction label="Organization settings" to="/settings/organization" icon={UserCog} />
        <QuickAction label="User management" to="/admin/users" icon={Users} />
      </section>

      <div className="grid gap-6 xl:grid-cols-[1.35fr_0.85fr]">
        <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
          <SectionTitle icon={TrendingUp} label="Top Tenders" />
          <div className="mt-4 space-y-3">
            {topTenders.length ? (
              topTenders.map((tender) => (
                <Link
                  key={tender.id || tender.reference_number}
                  to={`/tenders/${tender.id}`}
                  className="block rounded-lg border border-slate-200 bg-white p-4 transition hover:border-[#E30613] hover:shadow-sm"
                >
                  <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-slate-500">{tender.reference_number}</p>
                      <p className="mt-1 truncate text-base font-medium text-slate-950">{tender.title}</p>
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <StatusBadge status={tender.effective_status || tender.status} />
                        <Chip>{tender.submission_count || 0} bids</Chip>
                        {tender.lots_count ? <Chip>{tender.lots_count} lots</Chip> : null}
                      </div>
                    </div>
                    {tender.lots?.length ? (
                      <div className="flex max-w-xl flex-wrap gap-2 md:justify-end">
                        {tender.lots.map((lot) => (
                          <span
                            key={lot.id}
                            className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[11px] font-medium text-slate-700"
                          >
                            Lot {lot.lot_number}
                            <StatusBadge status={lot.status} compact />
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                </Link>
              ))
            ) : (
              <EmptyState label="No tender activity yet." />
            )}
          </div>
        </section>

        <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <SectionTitle icon={Bell} label="Notifications" />
            <div className="flex items-center gap-2">
              {unreadCount ? <Chip tone="red">{unreadCount} unread</Chip> : null}
              <Link to="/notifications" className="text-sm font-semibold text-[#E30613] hover:text-[#B30510]">
                View More
              </Link>
            </div>
          </div>

          <div className="mt-4 space-y-3">
            {combinedNotifications.length ? (
              combinedNotifications.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNotificationClick(item)}
                  className={`block w-full rounded-lg border px-4 py-3 text-left transition hover:border-[#E30613] ${
                    item.notificationId && !item.isRead ? 'border-red-200 bg-red-50' : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <StatusBadge status={item.title} compact />
                    <span className="text-xs text-slate-500">{formatRelativeTime(item.timestamp)}</span>
                  </div>
                  <p className="mt-2 line-clamp-2 text-sm text-slate-700">{item.message}</p>
                </button>
              ))
            ) : (
              <EmptyState label="No notifications." />
            )}
          </div>
        </section>
      </div>

      <section className="grid gap-4 lg:grid-cols-4">
        <ReportCard
          icon={BarChart3}
          label="Total Bids"
          value={stats.submissions_received || 0}
          meta={`${reports.total_bids_per_tender?.length || 0} tracked tenders`}
        />
        <ReportCard
          icon={BadgeCheck}
          label="Average Score"
          value={`${reports.average_evaluation_score || 0}%`}
          meta="Evaluated bids"
        />
        <ReportCard
          icon={Trophy}
          label="Success Rate"
          value={`${reports.tender_success_rate || 0}%`}
          meta="Awarded vs no award"
        />
        <ReportCard
          icon={LineChart}
          label="Participation"
          value={reports.supplier_participation_trends?.at(-1)?.suppliers || 0}
          meta={reports.supplier_participation_trends?.at(-1)?.period || 'No recent bids'}
        />
      </section>
    </div>
  );
}

function ManagerDashboard({ combinedNotifications, handleNotificationClick, stats, tenders, unreadCount }) {
  const managedCards = [
    { label: 'Draft', value: countByStatus(tenders, 'draft'), to: '/tenders?status=draft', icon: ClipboardList },
    { label: 'Review', value: countByStatus(tenders, 'review'), to: '/tenders?status=review', icon: ClipboardCheck },
    { label: 'Active', value: countByStatus(tenders, 'active'), to: '/tenders?status=active', icon: CalendarClock },
    { label: 'Evaluation', value: stats.evaluation_tenders || countByStatus(tenders, 'evaluation'), to: '/evaluations', icon: FileCheck2 },
    { label: 'Awarded', value: countByStatus(tenders, 'awarded'), to: '/tenders?status=awarded', icon: Trophy },
  ];
  const performanceRows = tenders
    .slice()
    .sort((left, right) => Number(right.total_bids || 0) - Number(left.total_bids || 0))
    .slice(0, 6);

  return (
    <div className="space-y-6">
      <DashboardHeader eyebrow="Manager Dashboard" title="Tender workbench" actionLabel="Create Tender" actionTo="/tenders" icon={ClipboardList} />

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {managedCards.map((card) => <SummaryCard key={card.label} {...card} />)}
      </section>

      <section className="grid gap-4 md:grid-cols-3">
        <QuickAction label="Create tender" to="/tenders" icon={ClipboardList} />
        <QuickAction label="Send to review" to="/tenders?status=draft" icon={ClipboardCheck} />
        <QuickAction label="Publish" to="/tenders?status=pending_approval" icon={FileCheck2} />
      </section>

      <div className="grid gap-6 xl:grid-cols-[1.2fr_0.8fr]">
        <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
          <SectionTitle icon={BarChart3} label="Bids Per Tender" />
          <div className="mt-4 space-y-3">
            {performanceRows.length ? performanceRows.map((tender) => (
              <Link key={tender.id} to={`/tenders/${tender.id}`} className="flex items-center justify-between gap-4 rounded-lg border border-slate-200 p-4 transition hover:border-[#E30613]">
                <div className="min-w-0">
                  <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-slate-500">{tender.reference_number}</p>
                  <p className="truncate text-sm font-medium text-slate-950">{tender.title}</p>
                </div>
                <Chip>{tender.total_bids || 0} bids</Chip>
              </Link>
            )) : <EmptyState label="No managed tenders yet." />}
          </div>
        </section>
        <NotificationsPanel
          combinedNotifications={combinedNotifications}
          handleNotificationClick={handleNotificationClick}
          unreadCount={unreadCount}
        />
      </div>
    </div>
  );
}

function CommitteeDashboard({ combinedNotifications, currentUser, handleNotificationClick, tenders, unreadCount }) {
  const email = currentUser?.email?.toLowerCase();
  const assigned = tenders.filter((tender) =>
    (tender.committee_members || []).some((member) => member.email?.toLowerCase() === email),
  );
  const pendingReview = assigned.filter((tender) =>
    (tender.committee_members || []).some(
      (member) => member.email?.toLowerCase() === email && member.decision_status === 'pending',
    ),
  );
  const readyEvaluation = assigned.filter((tender) =>
    tender.opening_at && new Date(tender.opening_at).getTime() <= Date.now(),
  );

  return (
    <div className="space-y-6">
      <DashboardHeader eyebrow="Committee Dashboard" title="Assigned tasks" actionLabel="Evaluate Bids" actionTo="/evaluations" icon={FileCheck2} />
      <section className="grid gap-4 sm:grid-cols-3">
        <SummaryCard label="Assigned" value={assigned.length} to="/tenders" icon={ClipboardList} />
        <SummaryCard label="Pending Review" value={pendingReview.length} to="/tenders?status=review" icon={ClipboardCheck} />
        <SummaryCard label="Ready Evaluation" value={readyEvaluation.length} to="/evaluations" icon={FileCheck2} />
      </section>

      <section className="grid gap-4 md:grid-cols-2">
        <QuickAction label="Accept / Reject review" to="/tenders?status=review" icon={ClipboardCheck} />
        <QuickAction label="Evaluate bids" to="/evaluations" icon={FileCheck2} />
      </section>

      <div className="grid gap-6 xl:grid-cols-[1.2fr_0.8fr]">
        <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
          <SectionTitle icon={ClipboardCheck} label="My Tenders" />
          <div className="mt-4 space-y-3">
            {assigned.length ? assigned.slice(0, 6).map((tender) => (
              <Link key={tender.id} to={`/tenders/${tender.id}`} className="block rounded-lg border border-slate-200 p-4 transition hover:border-[#E30613]">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-slate-500">{tender.reference_number}</p>
                    <p className="truncate text-sm font-medium text-slate-950">{tender.title}</p>
                  </div>
                  <StatusBadge status={tender.effective_status || tender.status} />
                </div>
              </Link>
            )) : <EmptyState label="No committee assignments." />}
          </div>
        </section>
        <NotificationsPanel
          combinedNotifications={combinedNotifications}
          handleNotificationClick={handleNotificationClick}
          unreadCount={unreadCount}
        />
      </div>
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

function DashboardHeader({ eyebrow, title, actionLabel, actionTo, icon: Icon }) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-[#E30613]">{eyebrow}</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-950">{title}</h1>
      </div>
      <Link
        to={actionTo}
        className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#E30613] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#B30510]"
      >
        <Icon size={16} />
        {actionLabel}
      </Link>
    </div>
  );
}

function SummaryCard({ label, value, to, icon: Icon }) {
  return (
    <Link
      to={to}
      className="group rounded-lg border border-slate-200 bg-white p-5 text-center shadow-sm transition hover:-translate-y-0.5 hover:border-[#E30613] hover:shadow-md"
      title={`Open ${label}`}
    >
      <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-red-50 text-[#E30613] transition group-hover:bg-[#E30613] group-hover:text-white">
        <Icon size={19} />
      </div>
      <p className="text-3xl font-semibold tracking-tight text-slate-950">{value || 0}</p>
      <p className="mt-1 text-xs font-medium uppercase tracking-[0.18em] text-slate-500">{label}</p>
    </Link>
  );
}

function QuickAction({ label, to, icon: Icon }) {
  return (
    <Link
      to={to}
      className="flex items-center justify-between rounded-lg border border-slate-200 bg-white p-4 text-sm font-semibold text-slate-800 shadow-sm transition hover:border-[#E30613] hover:text-[#E30613]"
    >
      <span className="inline-flex items-center gap-2">
        <Icon size={17} />
        {label}
      </span>
      <span className="text-[#E30613]">Open</span>
    </Link>
  );
}

function NotificationsPanel({ combinedNotifications, handleNotificationClick, unreadCount }) {
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <SectionTitle icon={Bell} label="Notifications" />
        <div className="flex items-center gap-2">
          {unreadCount ? <Chip tone="red">{unreadCount} unread</Chip> : null}
          <Link to="/notifications" className="text-sm font-semibold text-[#E30613] hover:text-[#B30510]">
            View More
          </Link>
        </div>
      </div>

      <div className="mt-4 space-y-3">
        {combinedNotifications.length ? (
          combinedNotifications.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNotificationClick(item)}
              className={`block w-full rounded-lg border px-4 py-3 text-left transition hover:border-[#E30613] ${
                item.notificationId && !item.isRead ? 'border-red-200 bg-red-50' : 'border-slate-200 bg-white'
              }`}
            >
              <div className="flex items-center justify-between gap-3">
                <StatusBadge status={item.title} compact />
                <span className="text-xs text-slate-500">{formatRelativeTime(item.timestamp)}</span>
              </div>
              <p className="mt-2 line-clamp-2 text-sm text-slate-700">{item.message}</p>
            </button>
          ))
        ) : (
          <EmptyState label="No notifications." />
        )}
      </div>
    </section>
  );
}

function SectionTitle({ icon: Icon, label }) {
  return (
    <div className="flex items-center gap-2">
      <Icon size={18} className="text-[#E30613]" />
      <h2 className="text-base font-semibold text-slate-950">{label}</h2>
    </div>
  );
}

function ReportCard({ icon: Icon, label, value, meta }) {
  return (
    <article className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm transition hover:border-[#E30613]">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-medium uppercase tracking-[0.18em] text-slate-500">{label}</p>
        <Icon size={18} className="text-[#E30613]" />
      </div>
      <p className="mt-4 text-2xl font-semibold tracking-tight text-slate-950">{value}</p>
      <p className="mt-1 text-sm text-slate-500">{meta}</p>
    </article>
  );
}

function Chip({ children, tone = 'gray' }) {
  const classes = tone === 'red'
    ? 'border-red-200 bg-red-50 text-[#E30613]'
    : 'border-slate-200 bg-slate-50 text-slate-600';
  return <span className={`rounded-full border px-3 py-1 text-[11px] font-medium ${classes}`}>{children}</span>;
}

function StatusBadge({ status, compact = false }) {
  const normalized = String(status || 'unknown').toLowerCase().replace(/\s+/g, '_');
  const red = ['cancelled', 'rejected', 'no_awarded', 'deadline'];
  const active = ['active', 'awarded', 'completed', 'open', 'workflow', 'submission'];
  const classes = red.includes(normalized)
    ? 'border-red-200 bg-red-50 text-[#E30613]'
    : active.includes(normalized)
      ? 'border-slate-900 bg-slate-900 text-white'
      : 'border-slate-200 bg-slate-50 text-slate-700';
  return (
    <span className={`inline-flex rounded-full border px-3 ${compact ? 'py-0.5 text-[10px]' : 'py-1 text-[11px]'} font-medium uppercase tracking-[0.16em] ${classes}`}>
      {String(status || 'unknown').replace(/_/g, ' ')}
    </span>
  );
}

function EmptyState({ label }) {
  return <p className="rounded-lg border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-500">{label}</p>;
}

function countByStatus(tenders, status) {
  return tenders.filter((tender) => (tender.effective_status || tender.status) === status).length;
}
