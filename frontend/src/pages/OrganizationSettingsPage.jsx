import { Upload } from 'lucide-react';
import { useEffect, useState } from 'react';
import CountryCodeSelect from '../components/CountryCodeSelect';
import { fetchOrganizationSettings, updateOrganizationSettings } from '../api';
import { formatRoleLabel, getDefaultTimezoneForCountry, TIMEZONE_CITY_OPTIONS, getTimezoneOption } from '../utils';
import { FORM_CONTROL_CLASS, FORM_TEXTAREA_CLASS } from '../ui';

const EMPTY_FORM = {
  name: '',
  registration_number: '',
  tagline: '',
  contact_email: '',
  contact_phone: '',
  website: '',
  address: '',
  country_code: '',
  currency_code: '',
  timezone_name: '',
  timezone_offset: '+03:00',
  departments: [],
  role_permissions: {},
  is_active: true,
};

const ROLE_PERMISSION_FIELDS = [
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

const STAFF_ROLE_OPTIONS = ['super_admin', 'admin', 'source_leader', 'procurement_officer', 'committee_member'];
const COMMITTEE_ROLE_OPTIONS = ['chair', 'reviewer', 'evaluator', 'observer'];
const COMMITTEE_ROLE_PERMISSION_FIELDS = [
  { key: 'respond_assignment', label: 'Accept / Reject Assignment' },
  { key: 'complete_review', label: 'Complete Review' },
  { key: 'grant_opening_permission', label: 'Grant Opening Permission' },
  { key: 'open_bids', label: 'Open Bids For Evaluation' },
  { key: 'award_tenders', label: 'Award Tenders' },
  { key: 'manage_contracts', label: 'Manage Contracts' },
  { key: 'manage_milestones', label: 'Manage Milestones' },
  { key: 'answer_clarifications', label: 'Answer Clarifications' },
  { key: 'manage_complaints', label: 'Manage Complaints' },
];

const FORM_KEYS = Object.keys(EMPTY_FORM);
const DEFAULT_PERMISSION_CATALOG = {
  staff_roles: STAFF_ROLE_OPTIONS,
  staff_permissions: ROLE_PERMISSION_FIELDS,
  committee_roles: COMMITTEE_ROLE_OPTIONS,
  committee_permissions: COMMITTEE_ROLE_PERMISSION_FIELDS,
};

export default function OrganizationSettingsPage({ currentUser, onUpdated }) {
  const canEdit = ['super_admin', 'admin'].includes(currentUser?.role);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [form, setForm] = useState(EMPTY_FORM);
  const [permissionCatalog, setPermissionCatalog] = useState(DEFAULT_PERMISSION_CATALOG);
  const [logoFile, setLogoFile] = useState(null);
  const [logoPreview, setLogoPreview] = useState('');
  const [departmentDraft, setDepartmentDraft] = useState('');

  useEffect(() => {
    async function loadSettings() {
      setLoading(true);
      setMessage('');

      try {
        const payload = await fetchOrganizationSettings();
        setForm(payload || EMPTY_FORM);
        setPermissionCatalog(payload?.permission_catalog || DEFAULT_PERMISSION_CATALOG);
        setLogoPreview(payload?.logo_url || '');
        setDepartmentDraft((payload?.departments || []).join(', '));
      } catch (error) {
        setMessage(error.message || 'Unable to load organization settings.');
      } finally {
        setLoading(false);
      }
    }

    loadSettings();
  }, []);

  async function handleSubmit(event) {
    event.preventDefault();
    if (!canEdit) {
      return;
    }
    setSaving(true);
    setMessage('');

    try {
      const formData = new FormData();
      Object.entries(form).forEach(([key, value]) => {
        if (!FORM_KEYS.includes(key)) {
          return;
        }
        if (key === 'departments' || key === 'role_permissions') {
          formData.append(key, JSON.stringify(value));
        } else {
          formData.append(key, String(value));
        }
      });
      if (logoFile) {
        formData.append('logo', logoFile);
      }

      const updated = await updateOrganizationSettings(formData);
      setForm(updated);
      setLogoPreview(updated?.logo_url || logoPreview);
      await onUpdated?.();
      setMessage('Organization settings updated.');
    } catch (error) {
      setMessage(error.message || 'Unable to update settings.');
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <LoadingPanel label="Loading organization settings" />;
  }

  return (
    <div className="space-y-8">
      <section className="rounded-[2rem] bg-white p-8 shadow-sm">
        <p className="text-[11px] font-bold uppercase tracking-[0.3em] text-red-600">Organization Settings</p>
        <h1 className="mt-3 text-4xl font-black tracking-tight">Institution profile</h1>
        <p className="mt-3 text-slate-500">
          Manage the branding and contact data for your organization workspace.
        </p>
      </section>

      {message ? (
        <div className="rounded-2xl border border-red-100 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
          {message}
        </div>
      ) : null}

      <form onSubmit={handleSubmit} className="grid gap-8 xl:grid-cols-[1.1fr_0.9fr]">
        <section className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
          <div className="grid gap-5 md:grid-cols-2">
            <Field label="Organization Name">
              <input value={form.name} onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))} className={FORM_CONTROL_CLASS} disabled={!canEdit} />
            </Field>
            <Field label="Registration Number">
              <input value={form.registration_number} onChange={(event) => setForm((prev) => ({ ...prev, registration_number: event.target.value }))} className={FORM_CONTROL_CLASS} disabled={!canEdit} />
            </Field>
            <Field label="Tagline">
              <input value={form.tagline} onChange={(event) => setForm((prev) => ({ ...prev, tagline: event.target.value }))} className={FORM_CONTROL_CLASS} disabled={!canEdit} />
            </Field>
            <Field label="Contact Email">
              <input value={form.contact_email} onChange={(event) => setForm((prev) => ({ ...prev, contact_email: event.target.value }))} className={FORM_CONTROL_CLASS} disabled={!canEdit} />
            </Field>
            <Field label="Contact Phone">
              <input value={form.contact_phone} onChange={(event) => setForm((prev) => ({ ...prev, contact_phone: event.target.value }))} className={FORM_CONTROL_CLASS} disabled={!canEdit} />
            </Field>
            <Field label="Website">
              <input value={form.website} onChange={(event) => setForm((prev) => ({ ...prev, website: event.target.value }))} className={FORM_CONTROL_CLASS} disabled={!canEdit} />
            </Field>
            <Field label="Country Code">
              <CountryCodeSelect
                value={form.country_code}
                onChange={(value) =>
                  setForm((prev) => ({
                    ...prev,
                    country_code: value,
                    timezone_name: value ? getDefaultTimezoneForCountry(value) : prev.timezone_name,
                    timezone_offset: getTimezoneOption(value ? getDefaultTimezoneForCountry(value) : prev.timezone_name).offset,
                  }))
                }
                placeholder="Search organization country"
                disabled={!canEdit}
              />
            </Field>
            <Field label="Currency">
              <input value={form.currency_code} onChange={(event) => setForm((prev) => ({ ...prev, currency_code: event.target.value }))} className={FORM_CONTROL_CLASS} disabled={!canEdit} />
            </Field>
            <Field label="Timezone">
              <select
                value={form.timezone_name}
                onChange={(event) => {
                  const option = getTimezoneOption(event.target.value);
                  setForm((prev) => ({ ...prev, timezone_name: event.target.value, timezone_offset: option.offset }));
                }}
                className={FORM_CONTROL_CLASS}
                disabled={!canEdit}
              >
                {TIMEZONE_CITY_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="GMT Offset">
              <input value={form.timezone_offset} onChange={(event) => setForm((prev) => ({ ...prev, timezone_offset: event.target.value }))} className={FORM_CONTROL_CLASS} disabled={!canEdit} />
            </Field>
            <label className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-4">
              <input
                type="checkbox"
                checked={Boolean(form.is_active)}
                onChange={(event) => setForm((prev) => ({ ...prev, is_active: event.target.checked }))}
                disabled={!canEdit}
              />
              <span className="text-sm font-medium text-slate-700">Organization is active</span>
            </label>
            <label className="md:col-span-2">
              <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Address</span>
              <textarea
                rows="4"
                value={form.address}
                onChange={(event) => setForm((prev) => ({ ...prev, address: event.target.value }))}
                className={FORM_TEXTAREA_CLASS}
                disabled={!canEdit}
              />
            </label>
            <label className="md:col-span-2">
              <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Departments</span>
              <textarea
                rows="3"
                value={departmentDraft}
                onChange={(event) => {
                  const value = event.target.value;
                  setDepartmentDraft(value);
                  setForm((prev) => ({
                    ...prev,
                    departments: value
                      .split(',')
                      .map((item) => item.trim())
                      .filter(Boolean),
                  }));
                }}
                className={FORM_TEXTAREA_CLASS}
                disabled={!canEdit}
                placeholder="Finance, Procurement, IT, Logistics"
              />
            </label>
          </div>

          {canEdit ? (
            <button
              type="submit"
              disabled={saving}
              className="mt-6 rounded-2xl bg-red-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-red-700 disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Save Organization'}
            </button>
          ) : (
            <div className="mt-6 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-500">
              This organization profile is view-only for your role.
            </div>
          )}
        </section>

        <aside className="space-y-6">
          <section className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-black tracking-tight">Logo</h2>
            <label className={`mt-5 block ${canEdit ? 'cursor-pointer' : 'cursor-default'}`}>
              <input
                type="file"
                accept="image/*"
                onChange={(event) => {
                  const file = event.target.files?.[0] || null;
                  setLogoFile(file);
                  if (file) {
                    setLogoPreview(URL.createObjectURL(file));
                  }
                }}
                className="hidden"
                disabled={!canEdit}
              />
              <div className={`flex h-56 flex-col items-center justify-center rounded-[1.75rem] border-2 border-dashed border-slate-200 bg-slate-50 px-6 text-center transition ${canEdit ? 'hover:border-red-300 hover:bg-red-50/40' : ''}`}>
              {logoPreview ? (
                <img src={logoPreview} alt="Organization logo" className="max-h-44 max-w-full object-contain" />
              ) : (
                <>
                  <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white text-red-600 shadow-sm">
                    <Upload size={24} />
                  </div>
                  <p className="mt-4 text-base font-bold text-slate-800">Choose organization logo</p>
                  <p className="mt-2 text-sm text-slate-500">Click here to upload a logo image for this workspace.</p>
                </>
              )}
              </div>
            </label>
            {canEdit ? (
            <label className="mt-5 inline-flex cursor-pointer items-center gap-3 rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold text-slate-700 transition hover:border-red-200 hover:text-red-600">
              <Upload size={16} />
              <span>{logoPreview ? 'Change Logo' : 'Upload Logo'}</span>
              <input
                type="file"
                accept="image/*"
                onChange={(event) => {
                  const file = event.target.files?.[0] || null;
                  setLogoFile(file);
                  if (file) {
                    setLogoPreview(URL.createObjectURL(file));
                  }
                }}
                className="hidden"
              />
            </label>
            ) : (
              <div className="mt-5 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-500">
                Only super admins and admins can update the organization logo.
              </div>
            )}
          </section>

          <section className="rounded-[2rem] bg-slate-900 p-6 text-white shadow-xl">
            <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-red-300">
              Editing as {formatRoleLabel(currentUser?.role)}
            </p>
            <p className="mt-3 text-sm text-slate-300">
              {canEdit
                ? 'Changes here only affect your organization record and the staff workspace under it.'
                : 'You are viewing the organization record and logo assigned to your staff workspace.'}
            </p>
          </section>

          <section className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-black tracking-tight">Role Permissions</h2>
            <div className="mt-5 space-y-4">
              {(permissionCatalog.staff_roles || STAFF_ROLE_OPTIONS).map((role) => (
                <div key={role} className="rounded-[1.5rem] border border-slate-200 p-4">
                  <p className="text-sm font-black text-slate-900">{formatRoleLabel(role)}</p>
                  <div className="mt-4 grid gap-3">
                    {(permissionCatalog.staff_permissions || ROLE_PERMISSION_FIELDS).map((permission) => (
                      <label key={permission.key} className="flex items-center justify-between gap-4 rounded-2xl bg-slate-50 px-4 py-3 text-sm text-slate-700">
                        <span>{permission.label}</span>
                        <input
                          type="checkbox"
                          checked={Boolean(form.role_permissions?.[role]?.[permission.key])}
                          disabled={!canEdit}
                          onChange={(event) =>
                            setForm((prev) => ({
                              ...prev,
                              role_permissions: {
                                ...(prev.role_permissions || {}),
                                [role]: {
                                  ...(prev.role_permissions?.[role] || {}),
                                  [permission.key]: event.target.checked,
                                },
                              },
                            }))
                          }
                        />
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-black tracking-tight">Tender Committee Roles</h2>
            <p className="mt-2 text-sm text-slate-500">
              Configure what each tender-assigned committee role can do inside a tender workflow.
            </p>
            <div className="mt-5 space-y-4">
              {(permissionCatalog.committee_roles || COMMITTEE_ROLE_OPTIONS).map((role) => (
                <div key={role} className="rounded-[1.5rem] border border-slate-200 p-4">
                  <p className="text-sm font-black text-slate-900">{formatRoleLabel(role)}</p>
                  <div className="mt-4 grid gap-3">
                    {(permissionCatalog.committee_permissions || COMMITTEE_ROLE_PERMISSION_FIELDS).map((permission) => (
                      <label key={permission.key} className="flex items-center justify-between gap-4 rounded-2xl bg-slate-50 px-4 py-3 text-sm text-slate-700">
                        <span>{permission.label}</span>
                        <input
                          type="checkbox"
                          checked={Boolean(form.role_permissions?.[role]?.[permission.key])}
                          disabled={!canEdit}
                          onChange={(event) =>
                            setForm((prev) => ({
                              ...prev,
                              role_permissions: {
                                ...(prev.role_permissions || {}),
                                [role]: {
                                  ...(prev.role_permissions?.[role] || {}),
                                  [permission.key]: event.target.checked,
                                },
                              },
                            }))
                          }
                        />
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </aside>
      </form>
    </div>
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

function Field({ label, children }) {
  return (
    <label className="block">
      <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">{label}</span>
      {children}
    </label>
  );
}
