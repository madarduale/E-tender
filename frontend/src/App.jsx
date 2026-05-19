import { useEffect, useRef, useState } from 'react';
import {
  Routes,
  Route,
  Navigate,
  NavLink,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import {
  BadgeCheck,
  Bell,
  ClipboardList,
  FileText,
  Globe2,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  ShieldCheck,
  UserCircle2,
  Users,
  X,
} from 'lucide-react';
import { fetchNotifications, fetchOrganizationSettings, fetchSession, logoutUser } from './api';
import AuthPage from './pages/AuthPage';
import DashboardPage from './pages/DashboardPage';
import TendersPage from './pages/TendersPage';
import TenderDetailPage from './pages/TenderDetailPage';
import EvaluationPage from './pages/EvaluationPage';
import BidDetailPage from './pages/BidDetailPage';
import ComplaintsPage from './pages/ComplaintsPage';
import AuditLogsPage from './pages/AuditLogsPage';
import OrganizationSettingsPage from './pages/OrganizationSettingsPage';
import AccountPage from './pages/AccountPage';
import AdminRegistrationPage from './pages/AdminRegistrationPage';
import NotificationsPage from './pages/NotificationsPage';
import SupplierHomePage from './pages/SupplierHomePage';
import SupplierPerformancePage from './pages/SupplierPerformancePage';
import SupplierPortalPage from './pages/SupplierPortalPage';
import SubmissionConfirmationPage from './pages/SubmissionConfirmationPage';
import TransparencyPortalPage from './pages/TransparencyPortalPage';
import TransparencyTenderDetailPage from './pages/TransparencyTenderDetailPage';
import TransparencyReportPage from './pages/TransparencyReportPage';
import { hasUserPermission, isStaffUser } from './permissions';
import { formatRoleLabel } from './utils';

function getHomePath(user) {
  if (!user) {
    return '/transparency';
  }
  return isStaffUser(user) ? '/dashboard' : '/supplier';
}

function ProtectedRoute({ currentUser, sessionLoading, allow, children }) {
  if (sessionLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-center">
          <div className="mx-auto mb-4 h-14 w-14 rounded-full border-4 border-red-600 border-t-transparent animate-spin" />
          <p className="text-sm font-bold uppercase tracking-[0.3em] text-slate-400">Loading session</p>
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return <Navigate replace to="/login" />;
  }

  if (allow && !allow(currentUser)) {
    return <Navigate replace to={getHomePath(currentUser)} />;
  }

  return children;
}

function SessionGate({ sessionLoading, children }) {
  if (sessionLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-center">
          <div className="mx-auto mb-4 h-14 w-14 rounded-full border-4 border-red-600 border-t-transparent animate-spin" />
          <p className="text-sm font-bold uppercase tracking-[0.3em] text-slate-400">Loading session</p>
        </div>
      </div>
    );
  }

  return children;
}

function Shell({ currentUser, organizationBrand, onLogout, children }) {
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(() => (typeof window === 'undefined' ? true : window.innerWidth >= 1024));
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const sidebarRef = useRef(null);
  const menuButtonRef = useRef(null);

  const publicLinks = [
    { to: '/transparency', label: 'Open Tenders', icon: Globe2 },
    { to: '/reports/transparency', label: 'Transparency Report', icon: ClipboardList },
  ];

  const privateLinks = isStaffUser(currentUser)
    ? [
        { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
        { to: '/tenders', label: 'Tenders', icon: FileText },
        { to: '/evaluations', label: 'Evaluations', icon: BadgeCheck },
        { to: '/complaints', label: 'Complaints', icon: Bell },
        { to: '/audit-logs', label: 'Audit Logs', icon: ClipboardList },
        { to: '/admin/users', label: 'Staff Access', icon: Users },
        { to: '/settings/organization', label: 'Organization', icon: Settings },
      ]
    : [
        { to: '/supplier', label: 'Supplier Home', icon: LayoutDashboard },
        { to: '/transparency', label: 'Open Tenders', icon: Globe2 },
        { to: '/complaints', label: 'Complaints', icon: Bell },
        { to: '/settings/account', label: 'Account', icon: UserCircle2 },
      ];

  const visiblePrivateLinks = privateLinks.filter((link) => {
    if (!currentUser || !isStaffUser(currentUser)) {
      return true;
    }
    if (link.to === '/evaluations') {
      return hasUserPermission(currentUser, 'evaluate_bids');
    }
    if (link.to === '/audit-logs') {
      return hasUserPermission(currentUser, 'view_audit_logs');
    }
    if (link.to === '/complaints') {
      return currentUser.role === 'supplier' || hasUserPermission(currentUser, 'manage_complaints');
    }
    if (link.to === '/settings/organization') {
      return hasUserPermission(currentUser, 'manage_organization');
    }
    if (link.to === '/admin/users') {
      return currentUser.role !== 'committee_member';
    }
    return true;
  });

  const showSidebar = Boolean(currentUser);

  useEffect(() => {
    function handleOutsideClick(event) {
      if (window.innerWidth >= 1024 || !sidebarOpen) {
        return;
      }
      const target = event.target;
      if (sidebarRef.current?.contains(target) || menuButtonRef.current?.contains(target)) {
        return;
      }
      setSidebarOpen(false);
    }

    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [sidebarOpen]);

  useEffect(() => {
    if (window.innerWidth < 1024) {
      setSidebarOpen(false);
    }
  }, [location.pathname]);

  useEffect(() => {
    let active = true;

    async function loadUnreadNotifications() {
      if (!currentUser || !isStaffUser(currentUser)) {
        if (active) {
          setUnreadNotifications(0);
        }
        return;
      }

      try {
        const payload = await fetchNotifications();
        if (active) {
          setUnreadNotifications((payload || []).filter((item) => !item.is_read).length);
        }
      } catch {
        if (active) {
          setUnreadNotifications(0);
        }
      }
    }

    function handleNotificationsChanged() {
      loadUnreadNotifications();
    }

    loadUnreadNotifications();
    window.addEventListener('notifications:changed', handleNotificationsChanged);
    return () => {
      active = false;
      window.removeEventListener('notifications:changed', handleNotificationsChanged);
    };
  }, [currentUser]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between px-4 py-4 lg:px-8">
          <div className="flex items-center gap-4">
            {showSidebar ? (
              <button
                ref={menuButtonRef}
                type="button"
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 text-slate-500 lg:hidden"
                onClick={() => setSidebarOpen((prev) => !prev)}
              >
                {sidebarOpen ? <X size={18} /> : <Menu size={18} />}
              </button>
            ) : null}
            <NavLink to={getHomePath(currentUser)} className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center overflow-hidden rounded-2xl bg-red-600 text-white shadow-lg shadow-red-600/20">
                {organizationBrand?.logo_url ? (
                  <img
                    src={organizationBrand.logo_url}
                    alt={`${organizationBrand.name || 'Organization'} logo`}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <ShieldCheck size={22} />
                )}
              </div>
              <div>
                <p className="text-lg font-black tracking-tight">{organizationBrand?.name || 'E-Tender'}</p>
                <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-red-600">Connected Workspace</p>
              </div>
            </NavLink>
          </div>

          <nav className="hidden items-center gap-2 lg:flex">
            {publicLinks.map((link) => (
              <TopNavLink key={link.to} link={link} />
            ))}
          </nav>

          <div className="flex items-center gap-3">
            {currentUser ? (
              <>
                <div className="hidden text-right md:block">
                  <p className="text-[10px] font-bold uppercase tracking-[0.25em] text-slate-400">
                    {formatRoleLabel(currentUser.role)}
                  </p>
                  <div className="flex items-center justify-end gap-2">
                    {currentUser.must_change_password ? (
                      <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.2em] text-amber-700">
                        Temporary Password
                      </span>
                    ) : null}
                    <p className="text-sm font-black">{currentUser.company_name || currentUser.full_name}</p>
                  </div>
                </div>
                <NavLink
                  to="/settings/account"
                  className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 text-slate-500 transition hover:border-red-200 hover:text-red-600"
                >
                  <UserCircle2 size={20} />
                </NavLink>
                {isStaffUser(currentUser) ? (
                  <NavLink
                    to="/notifications"
                    className="relative inline-flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 text-slate-500 transition hover:border-red-200 hover:text-red-600"
                  >
                    <Bell size={18} />
                    {unreadNotifications ? (
                      <span className="absolute -right-1 -top-1 inline-flex min-w-[1.35rem] items-center justify-center rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                        {unreadNotifications > 99 ? '99+' : unreadNotifications}
                      </span>
                    ) : null}
                  </NavLink>
                ) : null}
                <button
                  type="button"
                  onClick={onLogout}
                  className="inline-flex h-11 items-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-bold text-white transition hover:bg-black"
                >
                  <LogOut size={16} />
                  Logout
                </button>
              </>
            ) : (
              <NavLink
                to="/login"
                className="rounded-xl bg-slate-900 px-4 py-3 text-sm font-bold text-white transition hover:bg-black"
              >
                Login
              </NavLink>
            )}
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-[1440px]">
        {showSidebar ? (
          <aside
            ref={sidebarRef}
            className={`${
              sidebarOpen ? 'translate-x-0' : '-translate-x-full'
            } fixed inset-y-[73px] left-0 z-30 w-72 border-r border-slate-200 bg-white p-5 transition lg:static lg:translate-x-0`}
          >
            <div className="mb-4 rounded-3xl bg-slate-900 p-5 text-white">
              <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-red-400">Workspace</p>
              <p className="mt-2 text-xl font-black">{isStaffUser(currentUser) ? 'Staff Console' : 'Supplier Desk'}</p>
              <p className="mt-2 text-sm text-slate-300">
                {isStaffUser(currentUser)
                  ? 'Manage tenders, evaluations, and oversight actions.'
                  : 'Track bids, update your profile, and submit responses.'}
              </p>
            </div>

            <nav className="space-y-2">
              {visiblePrivateLinks.map((link) => (
                <SidebarLink
                  key={link.to}
                  link={link}
                  active={location.pathname === link.to || location.pathname.startsWith(`${link.to}/`)}
                  onSelect={() => {
                    if (window.innerWidth < 1024) {
                      setSidebarOpen(false);
                    }
                  }}
                />
              ))}
            </nav>
          </aside>
        ) : null}

        <main className="min-w-0 flex-1 px-4 py-6 lg:px-8 lg:py-8">{children}</main>
      </div>
    </div>
  );
}

function TopNavLink({ link }) {
  const Icon = link.icon;

  return (
    <NavLink
      to={link.to}
      className={({ isActive }) =>
        `inline-flex items-center gap-2 rounded-xl px-4 py-3 text-sm font-bold transition ${
          isActive ? 'bg-red-50 text-red-600' : 'text-slate-500 hover:bg-slate-100'
        }`
      }
    >
      <Icon size={16} />
      {link.label}
    </NavLink>
  );
}

function SidebarLink({ link, active, onSelect }) {
  const Icon = link.icon;

  return (
    <NavLink
      to={link.to}
      onClick={onSelect}
      className={`flex items-center gap-3 rounded-2xl px-4 py-3 text-sm font-bold transition ${
        active ? 'bg-red-50 text-red-600' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900'
      }`}
    >
      <Icon size={18} />
      {link.label}
    </NavLink>
  );
}

function ToastHost() {
  const [toasts, setToasts] = useState([]);

  useEffect(() => {
    function handleToast(event) {
      const toast = event.detail;
      setToasts((prev) => [...prev.slice(-3), toast]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== toast.id));
      }, 4200);
    }

    window.addEventListener('app:toast', handleToast);
    return () => window.removeEventListener('app:toast', handleToast);
  }, []);

  if (!toasts.length) {
    return null;
  }

  return (
    <div className="fixed right-4 top-4 z-[100] w-[min(24rem,calc(100vw-2rem))] space-y-3">
      {toasts.map((toast) => {
        const classes = toast.tone === 'error'
          ? 'border-red-200 bg-red-50 text-red-900'
          : toast.tone === 'warning'
            ? 'border-amber-200 bg-amber-50 text-amber-900'
            : 'border-emerald-200 bg-emerald-50 text-emerald-900';
        const dotClasses = toast.tone === 'error'
          ? 'bg-[#E30613]'
          : toast.tone === 'warning'
            ? 'bg-amber-500'
            : 'bg-emerald-500';

        return (
          <div key={toast.id} className={`flex items-start gap-3 rounded-2xl border px-4 py-3 shadow-xl shadow-slate-900/10 ${classes}`}>
            <span className={`mt-1 h-2.5 w-2.5 rounded-full ${dotClasses}`} />
            <p className="min-w-0 text-sm font-bold">{toast.message}</p>
            <button
              type="button"
              onClick={() => setToasts((prev) => prev.filter((item) => item.id !== toast.id))}
              className="ml-auto text-sm font-black opacity-60 transition hover:opacity-100"
            >
              &times;
            </button>
          </div>
        );
      })}
    </div>
  );
}

export default function App() {
  const navigate = useNavigate();
  const [sessionLoading, setSessionLoading] = useState(true);
  const [currentUser, setCurrentUser] = useState(null);
  const [organizationBrand, setOrganizationBrand] = useState(null);

  async function loadSession() {
    setSessionLoading(true);
    try {
      const response = await fetchSession();
      setCurrentUser(response?.authenticated ? response.user : null);
    } catch {
      setCurrentUser(null);
    } finally {
      setSessionLoading(false);
    }
  }

  useEffect(() => {
    loadSession();
  }, []);

  async function loadOrganizationBrand() {
    if (!currentUser) {
      setOrganizationBrand(null);
      return;
    }

    if (!isStaffUser(currentUser)) {
      setOrganizationBrand({
        name: currentUser.company_name || currentUser.full_name || 'Supplier',
        logo_url: currentUser.company_logo_url || '',
      });
      return;
    }

    try {
      const payload = await fetchOrganizationSettings();
      setOrganizationBrand(payload || null);
    } catch {
      setOrganizationBrand(null);
    }
  }

  useEffect(() => {
    loadOrganizationBrand();
  }, [currentUser]);

  async function handleAuthenticated(user) {
    setCurrentUser(user);
    navigate(getHomePath(user), { replace: true });
  }

  async function handleLogout() {
    await logoutUser();
    setCurrentUser(null);
    setOrganizationBrand(null);
    navigate('/login', { replace: true });
  }

  function renderWithShell(element) {
    return (
      <Shell currentUser={currentUser} organizationBrand={organizationBrand} onLogout={handleLogout}>
        {element}
      </Shell>
    );
  }

  return (
    <>
    <ToastHost />
    <Routes>
      <Route
        path="/"
        element={
          <SessionGate sessionLoading={sessionLoading}>
            <Navigate replace to={getHomePath(currentUser)} />
          </SessionGate>
        }
      />

      <Route
        path="/login"
        element={
          <SessionGate sessionLoading={sessionLoading}>
            {currentUser ? (
              <Navigate replace to={getHomePath(currentUser)} />
            ) : (
              <AuthPage onAuthenticated={handleAuthenticated} />
            )}
          </SessionGate>
        }
      />

      <Route path="/transparency" element={renderWithShell(<TransparencyPortalPage currentUser={currentUser} />)} />
      <Route path="/transparency/:slug" element={renderWithShell(<TransparencyTenderDetailPage />)} />
      <Route path="/reports/transparency" element={renderWithShell(<TransparencyReportPage currentUser={currentUser} />)} />

      <Route
        path="/dashboard"
        element={
          <ProtectedRoute currentUser={currentUser} sessionLoading={sessionLoading} allow={isStaffUser}>
            {renderWithShell(<DashboardPage currentUser={currentUser} />)}
          </ProtectedRoute>
        }
      />
      <Route
        path="/notifications"
        element={
          <ProtectedRoute currentUser={currentUser} sessionLoading={sessionLoading} allow={isStaffUser}>
            {renderWithShell(<NotificationsPage />)}
          </ProtectedRoute>
        }
      />
      <Route
        path="/tenders"
        element={
          <ProtectedRoute currentUser={currentUser} sessionLoading={sessionLoading} allow={isStaffUser}>
            {renderWithShell(<TendersPage currentUser={currentUser} />)}
          </ProtectedRoute>
        }
      />
      <Route
        path="/tenders/:tenderId"
        element={
          <ProtectedRoute currentUser={currentUser} sessionLoading={sessionLoading} allow={isStaffUser}>
            {renderWithShell(<TenderDetailPage currentUser={currentUser} />)}
          </ProtectedRoute>
        }
      />
      <Route
        path="/evaluations"
        element={
          <ProtectedRoute
            currentUser={currentUser}
            sessionLoading={sessionLoading}
            allow={(user) => isStaffUser(user) && hasUserPermission(user, 'evaluate_bids')}
          >
            {renderWithShell(<EvaluationPage currentUser={currentUser} />)}
          </ProtectedRoute>
        }
      />
      <Route
        path="/bids/:bidId"
        element={
          <ProtectedRoute currentUser={currentUser} sessionLoading={sessionLoading}>
            {renderWithShell(<BidDetailPage currentUser={currentUser} />)}
          </ProtectedRoute>
        }
      />
      <Route
        path="/complaints"
        element={
          <ProtectedRoute
            currentUser={currentUser}
            sessionLoading={sessionLoading}
            allow={(user) => user?.role === 'supplier' || (isStaffUser(user) && hasUserPermission(user, 'manage_complaints'))}
          >
            {renderWithShell(<ComplaintsPage currentUser={currentUser} />)}
          </ProtectedRoute>
        }
      />
      <Route
        path="/audit-logs"
        element={
          <ProtectedRoute
            currentUser={currentUser}
            sessionLoading={sessionLoading}
            allow={(user) => isStaffUser(user) && hasUserPermission(user, 'view_audit_logs')}
          >
            {renderWithShell(<AuditLogsPage />)}
          </ProtectedRoute>
        }
      />
      <Route
        path="/settings/organization"
        element={
          <ProtectedRoute
            currentUser={currentUser}
            sessionLoading={sessionLoading}
            allow={(user) => isStaffUser(user) && hasUserPermission(user, 'manage_organization')}
          >
            {renderWithShell(<OrganizationSettingsPage currentUser={currentUser} onUpdated={loadOrganizationBrand} />)}
          </ProtectedRoute>
        }
      />
      <Route
        path="/settings/account"
        element={
          <ProtectedRoute currentUser={currentUser} sessionLoading={sessionLoading}>
            {renderWithShell(
              <AccountPage currentUser={currentUser} onUpdated={loadSession} />,
            )}
          </ProtectedRoute>
        }
      />
      <Route
        path="/admin/users"
        element={
          <ProtectedRoute
            currentUser={currentUser}
            sessionLoading={sessionLoading}
            allow={(user) => isStaffUser(user) && hasUserPermission(user, 'manage_organization')}
          >
            {renderWithShell(<AdminRegistrationPage currentUser={currentUser} />)}
          </ProtectedRoute>
        }
      />
      <Route
        path="/supplier/performance"
        element={
          <ProtectedRoute
            currentUser={currentUser}
            sessionLoading={sessionLoading}
            allow={(user) => isStaffUser(user)}
          >
            {renderWithShell(<SupplierPerformancePage />)}
          </ProtectedRoute>
        }
      />

      <Route
        path="/supplier"
        element={
          <ProtectedRoute
            currentUser={currentUser}
            sessionLoading={sessionLoading}
            allow={(user) => user?.role === 'supplier'}
          >
            {renderWithShell(<SupplierHomePage currentUser={currentUser} />)}
          </ProtectedRoute>
        }
      />
      <Route
        path="/supplier/portal/:slug"
        element={
          <ProtectedRoute
            currentUser={currentUser}
            sessionLoading={sessionLoading}
            allow={(user) => user?.role === 'supplier'}
          >
            {renderWithShell(<SupplierPortalPage currentUser={currentUser} />)}
          </ProtectedRoute>
        }
      />
      <Route
        path="/submissions/:bidId/confirmation"
        element={
          <ProtectedRoute
            currentUser={currentUser}
            sessionLoading={sessionLoading}
            allow={(user) => user?.role === 'supplier'}
          >
            {renderWithShell(<SubmissionConfirmationPage />)}
          </ProtectedRoute>
        }
      />

      <Route
        path="*"
        element={
          <SessionGate sessionLoading={sessionLoading}>
            <Navigate replace to={getHomePath(currentUser)} />
          </SessionGate>
        }
      />
    </Routes>
    </>
  );
}
