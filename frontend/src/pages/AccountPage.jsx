import { useEffect, useMemo, useState } from 'react';
import { BadgeInfo, Building2, ShieldCheck } from 'lucide-react';
import { changeAccountPassword, updateAccountProfile } from '../api';
import { ALL_COUNTRY_OPTIONS } from '../data/countries';
import { FORM_CONTROL_CLASS } from '../ui';

export default function AccountPage({ currentUser, onUpdated }) {
  const [profileForm, setProfileForm] = useState({
    full_name: currentUser?.full_name || '',
    email: currentUser?.email || '',
    company_name: currentUser?.role === 'supplier'
      ? (currentUser?.company_name || '')
      : (currentUser?.organization?.name || currentUser?.company_name || ''),
    phone: currentUser?.phone || '',
    country_code: currentUser?.country_code || currentUser?.country_scopes?.[0] || '',
    country_scopes: currentUser?.country_scopes || [],
  });
  const [companyLogoFile, setCompanyLogoFile] = useState(null);
  const [companyLogoPreview, setCompanyLogoPreview] = useState(currentUser?.company_logo_url || '');
  const [passwordForm, setPasswordForm] = useState({
    old_password: '',
    new_password: '',
    confirm_password: '',
  });
  const [message, setMessage] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const isSupplier = currentUser?.role === 'supplier';
  const supplierKind = currentUser?.supplier_kind || 'company';
  const isCompanySupplier = supplierKind === 'company';
  const supplierLogoTitle = isCompanySupplier ? 'Company Logo' : 'Your Logo / Profile';

  useEffect(() => {
    setProfileForm({
      full_name: currentUser?.full_name || '',
      email: currentUser?.email || '',
      company_name: isSupplier ? (currentUser?.company_name || '') : (currentUser?.organization?.name || currentUser?.company_name || ''),
      phone: currentUser?.phone || '',
      country_code: currentUser?.country_code || currentUser?.country_scopes?.[0] || '',
      country_scopes: currentUser?.country_scopes || [],
    });
    setCompanyLogoFile(null);
    setCompanyLogoPreview(currentUser?.company_logo_url || '');
  }, [currentUser]);

  const profileScopeNames = useMemo(() => {
    return (currentUser?.country_scopes || []).map(
      (code) => ALL_COUNTRY_OPTIONS.find((country) => country.code === code)?.name || code,
    );
  }, [currentUser?.country_scopes]);

  const supplierCountryName = useMemo(() => {
    return ALL_COUNTRY_OPTIONS.find((country) => country.code === (currentUser?.country_code || currentUser?.country_scopes?.[0]))?.name || '';
  }, [currentUser?.country_code, currentUser?.country_scopes]);

  async function handleProfileSubmit(event) {
    event.preventDefault();
    setSavingProfile(true);
    setMessage('');

    try {
      const payload = isSupplier ? new FormData() : {
        full_name: profileForm.full_name,
        phone: profileForm.phone,
      };
      if (isSupplier) {
        payload.append('full_name', profileForm.full_name);
        payload.append('phone', profileForm.phone);
        if (isCompanySupplier) {
          payload.append('company_name', profileForm.company_name);
        }
        if (companyLogoFile) {
          payload.append('company_logo', companyLogoFile);
        }
      }

      await updateAccountProfile(payload);
      await onUpdated?.();
      setCompanyLogoFile(null);
      setMessage('Profile updated successfully.');
    } catch (error) {
      setMessage(error.message || 'Unable to update profile.');
    } finally {
      setSavingProfile(false);
    }
  }

  async function handlePasswordSubmit(event) {
    event.preventDefault();
    setMessage('');

    if (passwordForm.new_password !== passwordForm.confirm_password) {
      setMessage('New passwords do not match.');
      return;
    }

    setSavingPassword(true);

    try {
      await changeAccountPassword(passwordForm);
      setPasswordForm({
        old_password: '',
        new_password: '',
        confirm_password: '',
      });
      setMessage('Password changed successfully.');
    } catch (error) {
      setMessage(error.message || 'Unable to change password.');
    } finally {
      setSavingPassword(false);
    }
  }

  return (
    <div className="space-y-8">
      <section className="rounded-[2rem] bg-white p-8 shadow-sm">
        <p className="text-[11px] font-bold uppercase tracking-[0.3em] text-red-600">Account Settings</p>
        <h1 className="mt-3 text-4xl font-black tracking-tight">Profile and security</h1>
        <p className="mt-3 text-slate-500">Manage your real account information from the backend session profile.</p>
      </section>

      {message ? (
        <div className="rounded-2xl border border-red-100 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
          {message}
        </div>
      ) : null}

      <div className="grid gap-8 xl:grid-cols-[1.1fr_0.9fr]">
        <form onSubmit={handleProfileSubmit} className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-black tracking-tight">Profile</h2>
          <div className="mt-5 grid items-start gap-3 md:grid-cols-2">
            <InfoTile icon={BadgeInfo} label="Role" value={formatLabel(currentUser?.role)} />
            {isSupplier ? (
              <InfoTile icon={ShieldCheck} label="Supplier Type" value={formatLabel(supplierKind)} />
            ) : (
              <InfoTile icon={Building2} label="Organization" value={currentUser?.organization?.name || 'Not assigned'} />
            )}
          </div>

          <div className="mt-6 rounded-[1.5rem] border border-slate-200 bg-slate-50 p-4">
            <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Profile Snapshot</p>
            <div className="mt-4 grid items-start gap-3 md:grid-cols-2">
              <InfoTile label="Email" value={currentUser?.email || 'Not available'} />
              <InfoTile label="Country Code" value={currentUser?.country_code || currentUser?.country_scopes?.[0] || 'Not set'} />
              <InfoTile label="Country Scopes" value={formatList(currentUser?.country_scopes)} />
              <InfoTile label="State Scopes" value={formatList(currentUser?.state_scopes)} />
              <InfoTile label="City Scopes" value={formatList(currentUser?.city_scopes)} />
            </div>
          </div>

          <div className="mt-5 grid gap-5 md:grid-cols-2">
            <Field label="Full Name">
              <input
                value={profileForm.full_name}
                onChange={(event) => setProfileForm((prev) => ({ ...prev, full_name: event.target.value }))}
                className={FORM_CONTROL_CLASS}
              />
            </Field>
            <Field label="Email">
              <input
                type="email"
                value={profileForm.email}
                className={FORM_CONTROL_CLASS}
                disabled
              />
            </Field>
            <Field label="Phone">
              <input
                value={profileForm.phone}
                onChange={(event) => setProfileForm((prev) => ({ ...prev, phone: event.target.value }))}
                className={FORM_CONTROL_CLASS}
              />
            </Field>
            {isSupplier && isCompanySupplier ? (
              <Field label="Company Name">
                <input
                  value={profileForm.company_name}
                  onChange={(event) => setProfileForm((prev) => ({ ...prev, company_name: event.target.value }))}
                  className={FORM_CONTROL_CLASS}
                />
              </Field>
            ) : null}
          </div>

          {isSupplier ? (
            <div className="mt-5 rounded-[1.5rem] bg-slate-50 p-4">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                <div className="flex-1">
                  <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Supplier Country</p>
                  <p className="mt-3 text-sm text-slate-500">
                    {supplierCountryName ? `Selected: ${supplierCountryName}` : 'Choose the country for your supplier account during registration.'}
                  </p>
                </div>
                <div className="w-full rounded-[1.25rem] border border-slate-200 bg-white p-4 lg:max-w-xs">
                  <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">{supplierLogoTitle}</p>
                  <div className="mt-3 flex items-center gap-4">
                    <div className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-2xl bg-slate-100">
                      {companyLogoPreview ? (
                        <img src={companyLogoPreview} alt={supplierLogoTitle} className="h-full w-full object-cover" />
                      ) : (
                        <span className="text-xs font-bold uppercase tracking-[0.2em] text-slate-400">{isCompanySupplier ? 'Logo' : 'Profile'}</span>
                      )}
                    </div>
                    <label className="flex-1">
                      <span className="mb-2 block text-xs font-semibold text-slate-500">{isCompanySupplier ? 'Upload logo' : 'Upload image'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        className={FORM_CONTROL_CLASS}
                        onChange={(event) => {
                          const nextFile = event.target.files?.[0] || null;
                          setCompanyLogoFile(nextFile);
                          setCompanyLogoPreview(nextFile ? URL.createObjectURL(nextFile) : currentUser?.company_logo_url || '');
                        }}
                      />
                    </label>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="mt-5 rounded-[1.5rem] bg-slate-50 p-4">
              <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Country Scopes</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {profileScopeNames.length ? (
                  profileScopeNames.map((scope) => (
                    <span key={scope} className="rounded-full bg-white px-3 py-2 text-sm font-medium text-slate-700 shadow-sm">
                      {scope}
                    </span>
                  ))
                ) : (
                  <p className="text-sm text-slate-500">No country restrictions assigned.</p>
                )}
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={savingProfile}
            className="mt-6 rounded-2xl bg-red-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-red-700 disabled:opacity-60"
          >
            {savingProfile ? 'Saving...' : 'Save Profile'}
          </button>
        </form>

        <form onSubmit={handlePasswordSubmit} className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-black tracking-tight">Password</h2>
          <div className="mt-5 space-y-5">
            <Field label="Current Password">
              <input
                type="password"
                value={passwordForm.old_password}
                onChange={(event) => setPasswordForm((prev) => ({ ...prev, old_password: event.target.value }))}
                className={FORM_CONTROL_CLASS}
              />
            </Field>
            <Field label="New Password">
              <input
                type="password"
                value={passwordForm.new_password}
                onChange={(event) => setPasswordForm((prev) => ({ ...prev, new_password: event.target.value }))}
                className={FORM_CONTROL_CLASS}
              />
            </Field>
            <Field label="Confirm Password">
              <input
                type="password"
                value={passwordForm.confirm_password}
                onChange={(event) => setPasswordForm((prev) => ({ ...prev, confirm_password: event.target.value }))}
                className={FORM_CONTROL_CLASS}
              />
            </Field>
          </div>

          <button
            type="submit"
            disabled={savingPassword}
            className="mt-6 rounded-2xl bg-slate-900 px-5 py-3 text-sm font-bold text-white transition hover:bg-black disabled:opacity-60"
          >
            {savingPassword ? 'Updating...' : 'Change Password'}
          </button>
        </form>
      </div>
    </div>
  );
}

function formatLabel(value) {
  if (!value) {
    return 'Not available';
  }
  return String(value).replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatList(values) {
  if (!values || !values.length) {
    return 'Not set';
  }
  return values.join(', ');
}

function Field({ label, children }) {
  return (
    <label className="block">
      <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">{label}</span>
      {children}
    </label>
  );
}

function InfoTile({ icon: Icon, label, value }) {
  return (
    <div className="self-start rounded-[1.25rem] border border-slate-200 bg-white px-4 py-3">
      <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">
        {Icon ? <Icon size={14} className="text-red-600" /> : null}
        <span>{label}</span>
      </div>
      <p className="mt-2 text-sm font-medium text-slate-700">{value}</p>
    </div>
  );
}
