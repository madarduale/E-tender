import { useEffect, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import CountryCodeSelect from '../components/CountryCodeSelect';
import {
  fetchOrganizationSettings,
  fetchOrganizationStaff,
  inviteStaffUser,
  updateOrganizationStaff,
} from '../api';
import { ALL_COUNTRY_OPTIONS } from '../data/countries';
import { formatRoleLabel } from '../utils';
import { FORM_CONTROL_CLASS } from '../ui';

const DEFAULT_STAFF_ROLES = ['super_admin', 'admin', 'source_leader', 'procurement_officer', 'committee_member'];
const DEFAULT_STAFF_PERMISSIONS = [
  { key: 'manage_tenders', label: 'Manage Tenders' },
  { key: 'edit_tenders', label: 'Edit Tenders' },
  { key: 'publish_tenders', label: 'Publish Tenders' },
  { key: 'republish_tenders', label: 'Republish Tenders' },
  { key: 'approve_tenders', label: 'Approve Tenders' },
  { key: 'evaluate_bids', label: 'Evaluate Bids' },
  { key: 'extend_tenders', label: 'Extend Tenders' },
  { key: 'award_tenders', label: 'Award Tenders' },
  { key: 'manage_contracts', label: 'Manage Contracts' },
  { key: 'manage_milestones', label: 'Manage Milestones' },
  { key: 'manage_clarifications', label: 'Manage Clarifications' },
  { key: 'manage_complaints', label: 'Manage Complaints' },
  { key: 'view_audit_logs', label: 'View Audit Logs' },
  { key: 'manage_organization', label: 'Manage Organization' },
];

function createInviteForm(defaultRole, rolePermissions) {
  return {
    full_name: '',
    email: '',
    role: defaultRole,
    country_scopes: [],
    state_scopes: [],
    permissions: { ...(rolePermissions?.[defaultRole] || {}) },
  };
}

function createEditForm(staffUser) {
  if (!staffUser) {
    return null;
  }
  return {
    full_name: staffUser.full_name || '',
    email: staffUser.email || '',
    phone: staffUser.phone || '',
    role: staffUser.role || 'source_leader',
    country_scopes: staffUser.country_scopes || [],
    state_scopes: staffUser.state_scopes || [],
    city_scopes: staffUser.city_scopes || [],
    user_permissions: { ...(staffUser.user_permissions || {}) },
    must_change_password: Boolean(staffUser.must_change_password),
    is_active: Boolean(staffUser.is_active),
  };
}

export default function AdminRegistrationPage({ currentUser }) {
  const [loading, setLoading] = useState(true);
  const [permissionCatalog, setPermissionCatalog] = useState({
    staff_roles: DEFAULT_STAFF_ROLES,
    staff_permissions: DEFAULT_STAFF_PERMISSIONS,
  });
  const [rolePermissions, setRolePermissions] = useState(currentUser?.organization?.role_permissions || {});
  const [staffUsers, setStaffUsers] = useState([]);
  const [selectedStaffId, setSelectedStaffId] = useState('');
  const [inviteForm, setInviteForm] = useState(createInviteForm('admin', rolePermissions));
  const [editForm, setEditForm] = useState(null);
  const [message, setMessage] = useState('');
  const [temporaryPassword, setTemporaryPassword] = useState('');
  const [savingInvite, setSavingInvite] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [selectedCountry, setSelectedCountry] = useState('');
  const [editSelectedCountry, setEditSelectedCountry] = useState('');
  const [staffSearch, setStaffSearch] = useState('');

  const roleOptions = useMemo(() => {
    const catalogRoles = permissionCatalog.staff_roles || DEFAULT_STAFF_ROLES;
    if (currentUser?.role === 'super_admin') {
      return catalogRoles.filter((role) => role !== 'supplier');
    }
    return catalogRoles.filter((role) => role !== 'supplier' && role !== 'super_admin');
  }, [currentUser?.role, permissionCatalog.staff_roles]);

  const staffPermissions = permissionCatalog.staff_permissions || DEFAULT_STAFF_PERMISSIONS;

  const allowedCountries = useMemo(() => {
    if (currentUser?.role === 'super_admin' || !(currentUser?.country_scopes || []).length) {
      return ALL_COUNTRY_OPTIONS;
    }
    return ALL_COUNTRY_OPTIONS.filter((country) => currentUser.country_scopes.includes(country.code));
  }, [currentUser]);

  const selectedStaff = useMemo(
    () => staffUsers.find((staffUser) => String(staffUser.id) === String(selectedStaffId)) || null,
    [selectedStaffId, staffUsers],
  );

  const filteredStaffUsers = useMemo(() => {
    const needle = staffSearch.trim().toLowerCase();
    if (!needle) {
      return staffUsers;
    }
    return staffUsers.filter((staffUser) =>
      staffUser.full_name?.toLowerCase().includes(needle)
      || staffUser.email?.toLowerCase().includes(needle)
      || staffUser.role?.toLowerCase().includes(needle),
    );
  }, [staffSearch, staffUsers]);

  function permissionsForRole(role) {
    return { ...(rolePermissions?.[role] || {}) };
  }

  useEffect(() => {
    let active = true;

    async function loadManagementData() {
      setLoading(true);
      setMessage('');
      try {
        const [settings, staffPayload] = await Promise.all([
          fetchOrganizationSettings(),
          fetchOrganizationStaff(),
        ]);
        if (!active) {
          return;
        }
        const catalog = settings?.permission_catalog || {
          staff_roles: DEFAULT_STAFF_ROLES,
          staff_permissions: DEFAULT_STAFF_PERMISSIONS,
        };
        const permissions = settings?.role_permissions || currentUser?.organization?.role_permissions || {};
        const nextRoleOptions = currentUser?.role === 'super_admin'
          ? (catalog.staff_roles || DEFAULT_STAFF_ROLES).filter((role) => role !== 'supplier')
          : (catalog.staff_roles || DEFAULT_STAFF_ROLES).filter((role) => role !== 'supplier' && role !== 'super_admin');
        const defaultInviteRole = nextRoleOptions.includes('admin') ? 'admin' : (nextRoleOptions[0] || 'source_leader');

        setPermissionCatalog(catalog);
        setRolePermissions(permissions);
        setStaffUsers(staffPayload || []);
        setInviteForm(createInviteForm(defaultInviteRole, permissions));
        setSelectedStaffId((prev) => {
          if (prev && (staffPayload || []).some((staffUser) => String(staffUser.id) === String(prev))) {
            return prev;
          }
          return staffPayload?.[0]?.id ? String(staffPayload[0].id) : '';
        });
      } catch (error) {
        if (active) {
          setMessage(error.message || 'Unable to load staff management data.');
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    loadManagementData();
    return () => {
      active = false;
    };
  }, [currentUser]);

  useEffect(() => {
    if (!selectedStaff) {
      setEditForm(null);
      return;
    }
    setEditForm(createEditForm(selectedStaff));
  }, [selectedStaff]);

  async function loadStaffUsers() {
    const payload = await fetchOrganizationStaff();
    setStaffUsers(payload || []);
    return payload || [];
  }

  async function handleInviteSubmit(event) {
    event.preventDefault();
    setSavingInvite(true);
    setMessage('');
    setTemporaryPassword('');

    try {
      const response = await inviteStaffUser(inviteForm);
      const nextUsers = await loadStaffUsers();
      setTemporaryPassword(response.temporary_password || '');
      setMessage(`Staff account created for ${inviteForm.full_name}.`);
      const defaultRole = roleOptions.includes('admin') ? 'admin' : (roleOptions[0] || 'source_leader');
      setInviteForm(createInviteForm(defaultRole, rolePermissions));
      setSelectedCountry('');
      if (response?.user?.id) {
        setSelectedStaffId(String(response.user.id));
      } else if (nextUsers[0]?.id) {
        setSelectedStaffId(String(nextUsers[0].id));
      }
    } catch (error) {
      setMessage(error.message || 'Unable to create staff account.');
    } finally {
      setSavingInvite(false);
    }
  }

  async function handleEditSubmit(event) {
    event.preventDefault();
    if (!selectedStaff || !editForm) {
      return;
    }
    setSavingEdit(true);
    setMessage('');

    try {
      const updated = await updateOrganizationStaff(selectedStaff.id, editForm);
      setStaffUsers((prev) => prev.map((staffUser) => (
        staffUser.id === updated.id ? updated : staffUser
      )));
      setSelectedStaffId(String(updated.id));
      setMessage(`Updated ${updated.full_name}.`);
    } catch (error) {
      setMessage(error.message || 'Unable to update this staff member.');
    } finally {
      setSavingEdit(false);
    }
  }

  function toggleCountry(code) {
    setInviteForm((prev) => ({
      ...prev,
      country_scopes: prev.country_scopes.includes(code)
        ? prev.country_scopes.filter((item) => item !== code)
        : [...prev.country_scopes, code],
    }));
  }

  function toggleEditCountry(code) {
    setEditForm((prev) => (prev ? {
      ...prev,
      country_scopes: prev.country_scopes.includes(code)
        ? prev.country_scopes.filter((item) => item !== code)
        : [...prev.country_scopes, code],
    } : prev));
  }

  if (loading) {
    return <LoadingPanel label="Loading staff management" />;
  }

  return (
    <div className="space-y-8">
      <section className="rounded-[2rem] bg-white p-8 shadow-sm">
        <p className="text-[11px] font-bold uppercase tracking-[0.3em] text-red-600">Staff Management</p>
        <h1 className="mt-3 text-4xl font-black tracking-tight">Organization staff access</h1>
        <p className="mt-3 text-slate-500">
          Invite staff, then manage their roles, permissions, and geographic scopes for this organization.
        </p>
      </section>

      {message ? (
        <div className="rounded-2xl border border-red-100 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
          {message}
        </div>
      ) : null}

      <div className="grid items-start gap-8 xl:grid-cols-[0.95fr_1.05fr]">
        <form onSubmit={handleInviteSubmit} className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-black tracking-tight">Invite New Staff</h2>
          <div className="mt-5 grid gap-5 md:grid-cols-2">
            <Field label="Full Name">
              <input
                value={inviteForm.full_name}
                onChange={(event) => setInviteForm((prev) => ({ ...prev, full_name: event.target.value }))}
                className={FORM_CONTROL_CLASS}
                required
              />
            </Field>
            <Field label="Email">
              <input
                type="email"
                value={inviteForm.email}
                onChange={(event) => setInviteForm((prev) => ({ ...prev, email: event.target.value }))}
                className={FORM_CONTROL_CLASS}
                required
              />
            </Field>
            <Field label="Role">
              <select
                value={inviteForm.role}
                onChange={(event) => {
                  const nextRole = event.target.value;
                  setInviteForm((prev) => ({
                    ...prev,
                    role: nextRole,
                    permissions: permissionsForRole(nextRole),
                  }));
                }}
                className={FORM_CONTROL_CLASS}
              >
                {roleOptions.map((role) => (
                  <option key={role} value={role}>
                    {formatRoleLabel(role)}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <PermissionPanel
            title="Assigned Permissions"
            description="These permissions start from the selected role and can be adjusted for this specific user."
            permissions={staffPermissions}
            values={inviteForm.permissions}
            onToggle={(key, checked) =>
              setInviteForm((prev) => ({
                ...prev,
                permissions: {
                  ...(prev.permissions || {}),
                  [key]: checked,
                },
              }))
            }
          />

          <CountryScopePanel
            title="Country Scopes"
            selectedCountry={selectedCountry}
            onSelectedCountryChange={setSelectedCountry}
            countries={allowedCountries}
            selectedScopes={inviteForm.country_scopes}
            onAddCountry={() => {
              if (!selectedCountry) {
                return;
              }
              setInviteForm((prev) => ({
                ...prev,
                country_scopes: prev.country_scopes.includes(selectedCountry)
                  ? prev.country_scopes
                  : [...prev.country_scopes, selectedCountry],
              }));
              setSelectedCountry('');
            }}
            onToggleScope={toggleCountry}
          />

          <label className="mt-5 block">
            <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">State Scopes</span>
            <textarea
              rows="3"
              value={inviteForm.state_scopes.join(', ')}
              onChange={(event) =>
                setInviteForm((prev) => ({
                  ...prev,
                  state_scopes: event.target.value
                    .split(',')
                    .map((item) => item.trim())
                    .filter(Boolean),
                }))
              }
              className={FORM_CONTROL_CLASS}
              placeholder="Banadir, Hirshabelle, Puntland"
            />
          </label>

          <button
            type="submit"
            disabled={savingInvite}
            className="mt-6 rounded-2xl bg-red-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-red-700 disabled:opacity-60"
          >
            {savingInvite ? 'Creating...' : 'Create Staff Account'}
          </button>
        </form>

        <aside className="space-y-6">
          <section className="rounded-[2rem] bg-slate-900 p-6 text-white shadow-xl">
            <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-red-300">Current operator</p>
            <p className="mt-3 text-xl font-black">{currentUser?.full_name}</p>
            <p className="mt-2 text-sm text-slate-300">{formatRoleLabel(currentUser?.role)}</p>
          </section>

          {temporaryPassword ? (
            <section className="rounded-[2rem] border border-emerald-200 bg-emerald-50 p-6">
              <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-emerald-600">Temporary Password</p>
              <code className="mt-3 block text-2xl font-black tracking-[0.25em] text-emerald-700">
                {temporaryPassword}
              </code>
            </section>
          ) : null}

          <section className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-black tracking-tight">Organization Staff</h2>
                <p className="mt-2 text-sm text-slate-500">Use the search and select controls in the edit panel to jump directly to a staff member.</p>
              </div>
              <span className="rounded-full bg-slate-100 px-3 py-2 text-[11px] font-bold uppercase tracking-[0.2em] text-slate-600">
                {staffUsers.length} user{staffUsers.length === 1 ? '' : 's'}
              </span>
            </div>
            <div className="mt-5 grid items-start gap-3 md:grid-cols-3">
              <SummaryCard label="Admins" value={staffUsers.filter((item) => ['super_admin', 'admin'].includes(item.role)).length} />
              <SummaryCard label="Active" value={staffUsers.filter((item) => item.is_active).length} />
              <SummaryCard label="Password Reset" value={staffUsers.filter((item) => item.must_change_password).length} />
            </div>
          </section>
        </aside>
      </div>

      <section className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-red-600">Edit Staff Access</p>
            <h2 className="mt-2 text-2xl font-black tracking-tight">Search and select a staff member</h2>
            <p className="mt-2 text-sm text-slate-500">This keeps management compact even when your organization has many staff accounts.</p>
          </div>
          <div className="grid w-full gap-4 lg:max-w-3xl lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <label className="relative">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
              <input
                value={staffSearch}
                onChange={(event) => setStaffSearch(event.target.value)}
                className="w-full rounded-2xl border border-slate-200 bg-white py-3 pl-11 pr-4 text-sm outline-none transition focus:border-red-600"
                placeholder="Search by name, email, or role"
              />
            </label>
            <select
              value={selectedStaffId}
              onChange={(event) => setSelectedStaffId(event.target.value)}
              className={FORM_CONTROL_CLASS}
            >
              <option value="">{filteredStaffUsers.length ? 'Select a staff member' : 'No matching staff found'}</option>
              {filteredStaffUsers.map((staffUser) => (
                <option key={staffUser.id} value={staffUser.id}>
                  {staffUser.full_name} · {staffUser.email} · {formatRoleLabel(staffUser.role)}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {selectedStaff && editForm ? (
        <form onSubmit={handleEditSubmit} className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
            <div>
              <h2 className="mt-2 text-2xl font-black tracking-tight">{selectedStaff.full_name}</h2>
              <p className="mt-2 text-sm text-slate-500">Update role, permissions, and scopes for this staff member.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Tag>{formatRoleLabel(selectedStaff.role)}</Tag>
              <Tag>{selectedStaff.is_active ? 'Active account' : 'Inactive account'}</Tag>
            </div>
          </div>

          <div className="mt-6 grid gap-5 md:grid-cols-2 xl:grid-cols-4">
            <Field label="Full Name">
              <input
                value={editForm.full_name}
                onChange={(event) => setEditForm((prev) => ({ ...prev, full_name: event.target.value }))}
                className={FORM_CONTROL_CLASS}
                required
              />
            </Field>
            <Field label="Email">
              <input
                type="email"
                value={editForm.email}
                onChange={(event) => setEditForm((prev) => ({ ...prev, email: event.target.value }))}
                className={FORM_CONTROL_CLASS}
                required
              />
            </Field>
            <Field label="Phone">
              <input
                value={editForm.phone}
                onChange={(event) => setEditForm((prev) => ({ ...prev, phone: event.target.value }))}
                className={FORM_CONTROL_CLASS}
              />
            </Field>
            <Field label="Role">
              <select
                value={editForm.role}
                onChange={(event) => {
                  const nextRole = event.target.value;
                  setEditForm((prev) => ({
                    ...prev,
                    role: nextRole,
                    user_permissions: permissionsForRole(nextRole),
                  }));
                }}
                className={FORM_CONTROL_CLASS}
              >
                {roleOptions.map((role) => (
                  <option key={role} value={role}>
                    {formatRoleLabel(role)}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <div className="mt-5 grid items-start gap-4 md:grid-cols-2">
            <label className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-4">
              <input
                type="checkbox"
                checked={editForm.is_active}
                onChange={(event) => setEditForm((prev) => ({ ...prev, is_active: event.target.checked }))}
              />
              <span className="text-sm font-medium text-slate-700">Account is active</span>
            </label>
            <label className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-4">
              <input
                type="checkbox"
                checked={editForm.must_change_password}
                onChange={(event) => setEditForm((prev) => ({ ...prev, must_change_password: event.target.checked }))}
              />
              <span className="text-sm font-medium text-slate-700">Require password reset on next login</span>
            </label>
          </div>

          <PermissionPanel
            title="User Permission Overrides"
            description="These are the effective permission switches saved directly on this user."
            permissions={staffPermissions}
            values={editForm.user_permissions}
            onToggle={(key, checked) =>
              setEditForm((prev) => ({
                ...prev,
                user_permissions: {
                  ...(prev.user_permissions || {}),
                  [key]: checked,
                },
              }))
            }
          />

          <CountryScopePanel
            title="Country Scopes"
            selectedCountry={editSelectedCountry}
            onSelectedCountryChange={setEditSelectedCountry}
            countries={allowedCountries}
            selectedScopes={editForm.country_scopes}
            onAddCountry={() => {
              if (!editSelectedCountry) {
                return;
              }
              setEditForm((prev) => ({
                ...prev,
                country_scopes: prev.country_scopes.includes(editSelectedCountry)
                  ? prev.country_scopes
                  : [...prev.country_scopes, editSelectedCountry],
              }));
              setEditSelectedCountry('');
            }}
            onToggleScope={toggleEditCountry}
          />

          <div className="mt-5 grid gap-5 md:grid-cols-2">
            <label className="block">
              <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">State Scopes</span>
              <textarea
                rows="3"
                value={editForm.state_scopes.join(', ')}
                onChange={(event) =>
                  setEditForm((prev) => ({
                    ...prev,
                    state_scopes: event.target.value
                      .split(',')
                      .map((item) => item.trim())
                      .filter(Boolean),
                  }))
                }
                className={FORM_CONTROL_CLASS}
                placeholder="Banadir, Hirshabelle, Puntland"
              />
            </label>
            <label className="block">
              <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">City Scopes</span>
              <textarea
                rows="3"
                value={editForm.city_scopes.join(', ')}
                onChange={(event) =>
                  setEditForm((prev) => ({
                    ...prev,
                    city_scopes: event.target.value
                      .split(',')
                      .map((item) => item.trim())
                      .filter(Boolean),
                  }))
                }
                className={FORM_CONTROL_CLASS}
                placeholder="Mogadishu, Galkayo"
              />
            </label>
          </div>

          <button
            type="submit"
            disabled={savingEdit}
            className="mt-6 rounded-2xl bg-slate-900 px-5 py-3 text-sm font-bold text-white transition hover:bg-black disabled:opacity-60"
          >
            {savingEdit ? 'Saving...' : 'Save Staff Changes'}
          </button>
        </form>
      ) : (
        <div className="rounded-[2rem] border border-dashed border-slate-200 bg-white px-6 py-14 text-center text-slate-500">
          Choose a staff member from the search-and-select section to start editing access.
        </div>
      )}
    </div>
  );
}

function SummaryCard({ label, value }) {
  return (
    <div className="self-start rounded-[1.5rem] border border-slate-200 bg-slate-50 px-4 py-4">
      <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-slate-400">{label}</p>
      <p className="mt-2 text-2xl font-black text-slate-900">{value}</p>
    </div>
  );
}

function PermissionPanel({ title, description, permissions, values, onToggle }) {
  return (
    <div className="mt-5 rounded-[1.5rem] bg-slate-50 p-4">
      <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">{title}</p>
      <p className="mt-2 text-sm text-slate-500">{description}</p>
      <div className="mt-4 grid items-start gap-3 md:grid-cols-2">
        {permissions.map((permission) => (
          <label key={permission.key} className="flex items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700">
            <span>{permission.label}</span>
            <input
              type="checkbox"
              checked={Boolean(values?.[permission.key])}
              onChange={(event) => onToggle(permission.key, event.target.checked)}
            />
          </label>
        ))}
      </div>
    </div>
  );
}

function CountryScopePanel({
  title,
  selectedCountry,
  onSelectedCountryChange,
  countries,
  selectedScopes,
  onAddCountry,
  onToggleScope,
}) {
  return (
    <div className="mt-5 rounded-[1.5rem] bg-slate-50 p-4">
      <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">{title}</p>
      <div className="mt-4 flex flex-col gap-3 md:flex-row md:items-center">
        <div className="flex-1">
          <CountryCodeSelect
            value={selectedCountry}
            onChange={onSelectedCountryChange}
            placeholder="Search and select a country"
            options={countries}
          />
        </div>
        <button
          type="button"
          onClick={onAddCountry}
          className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm font-bold text-slate-700 transition hover:border-red-200 hover:text-red-600"
        >
          Add Country
        </button>
      </div>
      <div className="mt-4 flex flex-wrap gap-3">
        {selectedScopes.map((countryCode) => (
          <button
            key={countryCode}
            type="button"
            onClick={() => onToggleScope(countryCode)}
            className="rounded-full bg-red-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-red-700"
          >
            {countries.find((country) => country.code === countryCode)?.name || countryCode}
          </button>
        ))}
        {!selectedScopes.length ? (
          <p className="text-sm text-slate-500">No country scopes selected yet.</p>
        ) : null}
      </div>
    </div>
  );
}

function Field({ label, children }) {
  return (
    <label className="block">
      <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">{label}</span>
      {children}
    </label>
  );
}

function Tag({ children }) {
  return (
    <span className="rounded-full bg-slate-100 px-3 py-2 text-[11px] font-bold uppercase tracking-[0.16em] text-slate-600">
      {children}
    </span>
  );
}

function LoadingPanel({ label }) {
  return (
    <div className="min-h-[50vh] flex items-center justify-center">
      <div className="text-center">
        <div className="mx-auto mb-4 h-14 w-14 rounded-full border-4 border-red-600 border-t-transparent animate-spin" />
        <p className="text-sm font-bold uppercase tracking-[0.3em] text-slate-400">{label}</p>
      </div>
    </div>
  );
}
