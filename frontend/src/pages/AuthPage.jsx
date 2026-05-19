import { useState } from 'react';
import {
  ArrowRight,
  Building,
  Globe,
  Lock,
  Mail,
  Phone,
  ShieldCheck,
  User,
} from 'lucide-react';
import {
  fetchSession,
  forgotPassword,
  loginUser,
  registerSupplier,
  requestTwoFactorCode,
  verifyTwoFactorCode,
} from '../api';
import CountryCodeSelect from '../components/CountryCodeSelect';
import TagMultiSelect from '../components/TagMultiSelect';
import { getCountryName } from '../data/countries';
import { FORM_CONTROL_WITH_ICON_CLASS } from '../ui';

function AuthPage({ onAuthenticated, initialMode = 'login' }) {
  const [mode, setMode] = useState(initialMode);
  const [form, setForm] = useState({
    full_name: '',
    supplier_kind: 'company',
    company_name: '',
    phone: '',
    country_code: '',
    application_levels: ['country'],
    country_scopes: [],
    state_scopes: [],
    city_scopes: [],
    email: '',
    password: '',
    confirm_password: '',
  });
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [pendingTwoFactor, setPendingTwoFactor] = useState(false);
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  function updateField(field, value) {
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  function toggleApplicationLevel(level, checked) {
    setForm((prev) => {
      const nextLevels = checked
        ? [...new Set([...prev.application_levels, level])]
        : prev.application_levels.filter((item) => item !== level);
      const keepCountryScopes = checked
        || level !== 'country'
        || nextLevels.includes('state')
        || nextLevels.includes('city');
      return {
        ...prev,
        application_levels: nextLevels,
        country_scopes: keepCountryScopes ? prev.country_scopes : [],
        state_scopes: checked || level !== 'state' ? prev.state_scopes : [],
        city_scopes: checked || level !== 'city' ? prev.city_scopes : [],
        country_code: keepCountryScopes ? prev.country_code : '',
      };
    });
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setSubmitting(true);
    setMessage('');

    try {
      if (mode === 'login') {
        const response = await loginUser({
          identifier: form.email,
          password: form.password,
        });

        if (response.requires_2fa) {
          await requestTwoFactorCode();
          setPendingTwoFactor(true);
          setMessage('Verification code sent. Check your configured 2FA channel.');
        } else {
          onAuthenticated(response.user);
        }
      } else {
        if (form.password !== form.confirm_password) {
          throw new Error('Password and confirmation do not match.');
        }
      const response = await registerSupplier({
        ...form,
        country_code: form.country_scopes[0] || form.country_code || '',
      });
        onAuthenticated(response.user);
      }
    } catch (error) {
      setMessage(error.message || 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVerify(event) {
    event.preventDefault();
    setSubmitting(true);
    setMessage('');

    try {
      await verifyTwoFactorCode(twoFactorCode);
      const session = await fetchSession();
      onAuthenticated(session.user);
    } catch (error) {
      setMessage(error.message || 'Verification failed.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleForgotPassword() {
    if (!form.email.trim()) {
      setMessage('Enter your email or username first, then request a temporary password.');
      return;
    }

    setSubmitting(true);
    setMessage('');
    try {
      const response = await forgotPassword(form.email.trim());
      setMessage(response.detail || 'If the account exists, a temporary password has been sent.');
    } catch (error) {
      setMessage(error.message || 'Unable to request a temporary password.');
    } finally {
      setSubmitting(false);
    }
  }

  if (pendingTwoFactor) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-md rounded-[2rem] border border-slate-200 bg-white p-10 shadow-xl">
          <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-2xl bg-red-600 text-white">
            <Lock size={30} />
          </div>
          <h1 className="text-center text-3xl font-black tracking-tight">Two-Factor Check</h1>
          <p className="mt-3 text-center text-sm text-slate-500">
            Enter the verification code to unlock the connected workspace.
          </p>

          {message ? (
            <div className="mt-6 rounded-2xl border border-red-100 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
              {message}
            </div>
          ) : null}

          <form onSubmit={handleVerify} className="mt-8 space-y-5">
            <input
              value={twoFactorCode}
              onChange={(event) => setTwoFactorCode(event.target.value)}
              maxLength={6}
              required
              className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-5 py-4 text-center text-3xl font-black tracking-[0.4em] outline-none transition focus:border-red-600 focus:shadow-[0_0_0_3px_rgba(220,38,38,0.08)]"
              placeholder="000000"
            />
            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-2xl bg-red-600 px-5 py-4 text-sm font-bold text-white transition hover:bg-red-700 disabled:opacity-60"
            >
              {submitting ? 'Verifying...' : 'Continue'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white lg:grid lg:grid-cols-2">
      <section className="relative overflow-hidden bg-slate-900 px-8 py-12 text-white lg:px-16 lg:py-20">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,_rgba(220,38,38,0.35),transparent_35%),linear-gradient(160deg,#0f172a,#111827)]" />
        <div className="relative z-10 flex h-full flex-col justify-between">
          <div>
            <div className="mb-10 flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-red-600 text-white">
                <ShieldCheck size={26} />
              </div>
              <div>
                <p className="text-xl font-black tracking-tight">E-Tender</p>
                <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-red-300">Real Data Connected</p>
              </div>
            </div>
            <p className="mb-4 text-[10px] font-bold uppercase tracking-[0.3em] text-red-300">Tender Operations</p>
            <h1 className="max-w-xl text-5xl font-black leading-tight tracking-tight lg:text-6xl">
              Tender screens, now live against your backend.
            </h1>
            <p className="mt-6 max-w-lg text-lg text-slate-300">
              Sign in as staff to manage tenders and oversight, or register as a supplier to submit bids through the public flow.
            </p>
          </div>

          <div className="grid gap-4 rounded-[2rem] border border-white/10 bg-white/5 p-6 backdrop-blur">
            <p className="text-sm font-bold text-white">What’s connected</p>
            <div className="grid gap-3 text-sm text-slate-300 md:grid-cols-2">
              <p>Dashboard metrics and notifications</p>
              <p>Tender registry and detail pages</p>
              <p>Supplier dashboard and bid submissions</p>
              <p>Complaints, audit logs, and staff management</p>
            </div>
          </div>
        </div>
      </section>

      <section className="flex items-center justify-center bg-slate-50 px-6 py-12 lg:px-12">
        <div className="w-full max-w-xl rounded-[2rem] border border-slate-200 bg-white p-8 shadow-xl lg:p-10">
          <div className="mb-8">
            <h2 className="text-3xl font-black tracking-tight">
              {mode === 'login' ? 'Sign In' : 'Create Supplier Account'}
            </h2>
            <p className="mt-2 text-sm text-slate-500">
              {mode === 'login'
                ? 'Use your real backend credentials to access the platform.'
                : 'Register a supplier account and start submitting bids.'}
            </p>
          </div>

          {message ? (
            <div className="mb-6 rounded-2xl border border-red-100 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
              {message}
            </div>
          ) : null}

          <form onSubmit={handleSubmit} className="space-y-5">
            {mode === 'register' ? (
              <>
                <Field label="Full Name" icon={User}>
                  <input
                    required
                    value={form.full_name}
                    onChange={(event) => updateField('full_name', event.target.value)}
                    className={FORM_CONTROL_WITH_ICON_CLASS}
                    placeholder="Ahmed Hassan"
                  />
                </Field>
                <label className="block">
                  <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">
                    Supplier Type
                  </span>
                  <select
                    value={form.supplier_kind}
                    onChange={(event) => updateField('supplier_kind', event.target.value)}
                    className={FORM_CONTROL_WITH_ICON_CLASS}
                  >
                    <option value="company">Company</option>
                    <option value="individual">Individual</option>
                  </select>
                </label>
                {form.supplier_kind === 'company' ? (
                  <Field label="Company Name" icon={Building}>
                    <input
                      required
                      value={form.company_name}
                      onChange={(event) => updateField('company_name', event.target.value)}
                      className={FORM_CONTROL_WITH_ICON_CLASS}
                      placeholder="Horn Engineering Ltd"
                    />
                  </Field>
                ) : null}
                <Field label="Phone" icon={Phone}>
                  <input
                    value={form.phone}
                    onChange={(event) => updateField('phone', event.target.value)}
                    className={FORM_CONTROL_WITH_ICON_CLASS}
                    placeholder="+252..."
                  />
                </Field>
                <div className="rounded-[1.5rem] border border-slate-200 bg-slate-50 p-4 md:col-span-2">
                  <div className="flex items-center gap-2">
                    <Globe size={18} className="text-red-600" />
                    <span className="text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">
                      Supplier Coverage
                    </span>
                  </div>
                  <p className="mt-2 text-sm text-slate-500">
                    Choose one or more places this supplier can apply from and use to match tenders.
                  </p>
                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    {['international', 'country', 'state', 'city'].map((level) => (
                      <label key={level} className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-700">
                        <input
                          type="checkbox"
                          checked={form.application_levels.includes(level)}
                          onChange={(event) => toggleApplicationLevel(level, event.target.checked)}
                        />
                        <span className="capitalize">{level}</span>
                      </label>
                    ))}
                  </div>
                </div>

                {form.application_levels.some((level) => ['country', 'state', 'city'].includes(level)) ? (
                  <label className="block md:col-span-2">
                    <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">
                      Country
                    </span>
                    <CountryCodeSelect
                      value={form.country_code}
                      onChange={(value) => {
                        setForm((prev) => ({
                          ...prev,
                          country_code: value,
                          country_scopes: value ? [value] : [],
                        }));
                      }}
                      placeholder="Search and select a country"
                    />
                    {form.country_code ? (
                      <p className="mt-2 text-sm text-slate-500">Selected: {getCountryName(form.country_code)}</p>
                    ) : (
                      <p className="mt-2 text-sm text-slate-500">Pick one country for this supplier account.</p>
                    )}
                  </label>
                ) : null}

                {form.application_levels.includes('state') ? (
                  <label className="block md:col-span-2">
                    <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">
                      States
                    </span>
                    <TagMultiSelect
                      values={form.state_scopes}
                      onChange={(values) => updateField('state_scopes', values)}
                      placeholder="Type a state and press Enter"
                      emptyLabel="No states selected yet."
                    />
                  </label>
                ) : null}

                {form.application_levels.includes('city') ? (
                  <label className="block md:col-span-2">
                    <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">
                      Cities
                    </span>
                    <TagMultiSelect
                      values={form.city_scopes}
                      onChange={(values) => updateField('city_scopes', values)}
                      placeholder="Type a city and press Enter"
                      emptyLabel="No cities selected yet."
                    />
                  </label>
                ) : null}
              </>
            ) : null}

            <Field label="Email or Username" icon={Mail}>
              <input
                required
                type="text"
                value={form.email}
                onChange={(event) => updateField('email', event.target.value)}
                className={FORM_CONTROL_WITH_ICON_CLASS}
                placeholder="name@company.com or username"
              />
            </Field>

            <Field label="Password" icon={Lock}>
              <input
                required
                type={showPassword ? 'text' : 'password'}
                value={form.password}
                onChange={(event) => updateField('password', event.target.value)}
                className={FORM_CONTROL_WITH_ICON_CLASS}
                placeholder="••••••••"
              />
            </Field>

            {mode === 'login' ? (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleForgotPassword}
                  disabled={submitting}
                  className="text-sm font-bold text-red-600 transition hover:underline disabled:opacity-60"
                >
                  Forgot password?
                </button>
              </div>
            ) : null}

            {mode === 'register' ? (
              <Field label="Confirm Password" icon={Lock}>
                <input
                  required
                  type={showPassword ? 'text' : 'password'}
                  value={form.confirm_password}
                  onChange={(event) => updateField('confirm_password', event.target.value)}
                  className={FORM_CONTROL_WITH_ICON_CLASS}
                  placeholder="••••••••"
                />
              </Field>
            ) : null}

            <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-600">
              <input
                type="checkbox"
                checked={showPassword}
                onChange={(event) => setShowPassword(event.target.checked)}
              />
              Show password
            </label>

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-red-600 px-5 py-4 text-sm font-bold text-white transition hover:bg-red-700 disabled:opacity-60"
            >
              {submitting ? 'Working...' : mode === 'login' ? 'Sign In' : 'Create Account'}
              <ArrowRight size={18} />
            </button>
          </form>

          <p className="mt-6 text-center text-sm text-slate-500">
            {mode === 'login' ? 'Need a supplier account?' : 'Already have an account?'}
            <button
              type="button"
              onClick={() => setMode((prev) => (prev === 'login' ? 'register' : 'login'))}
              className="ml-2 font-bold text-red-600 hover:underline"
            >
              {mode === 'login' ? 'Register here' : 'Sign in'}
            </button>
          </p>
        </div>
      </section>
    </div>
  );
}

function Field({ children, icon: Icon, label }) {
  return (
    <label className="block">
      <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">
        {label}
      </span>
      <div className="relative">
        <Icon className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
        {children}
      </div>
    </label>
  );
}

export default AuthPage;
