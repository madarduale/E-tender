import { useEffect, useMemo, useState } from 'react';
import { BarChart3, Globe2, Trophy } from 'lucide-react';
import { fetchPublicAwards, fetchPublicTenders } from '../api';
import { formatDate } from '../utils';

const STAFF_ROLES = ['super_admin', 'admin', 'source_leader', 'procurement_officer', 'committee_member'];

export default function TransparencyReportPage({ currentUser }) {
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [tenders, setTenders] = useState([]);
  const [awards, setAwards] = useState([]);
  const staffView = STAFF_ROLES.includes(currentUser?.role);

  useEffect(() => {
    async function loadData() {
      setLoading(true);
      setMessage('');

      try {
        const [tenderPayload, awardPayload] = await Promise.all([
          fetchPublicTenders(),
          fetchPublicAwards(),
        ]);
        setTenders(tenderPayload || []);
        setAwards(awardPayload || []);
      } catch (error) {
        setMessage(error.message || 'Unable to load transparency report.');
      } finally {
        setLoading(false);
      }
    }

    loadData();
  }, []);

  const byCountry = useMemo(() => {
    const grouped = {};
    tenders.forEach((tender) => {
      const code = tender.is_international ? 'International' : (tender.country_code || 'N/A');
      grouped[code] = (grouped[code] || 0) + 1;
    });
    return Object.entries(grouped).sort((left, right) => right[1] - left[1]);
  }, [tenders]);

  const latestAwards = useMemo(
    () => [...awards].sort((left, right) => new Date(right.awarded_at) - new Date(left.awarded_at)).slice(0, 8),
    [awards],
  );

  if (loading) {
    return <LoadingPanel label="Loading transparency report" />;
  }

  return (
    <div className="space-y-8">
      <section className="rounded-[2rem] bg-white p-8 shadow-sm">
        <p className="text-[11px] font-bold uppercase tracking-[0.3em] text-red-600">
          {staffView ? 'Organization Transparency Report' : 'Transparency Report'}
        </p>
        <h1 className="mt-3 text-4xl font-black tracking-tight">
          {staffView ? 'Your organization public tender snapshot' : 'Public tender snapshot'}
        </h1>
        <p className="mt-3 text-slate-500">
          {staffView
            ? 'Aggregated from the organization-scoped transparency endpoints for the current staff workspace.'
            : 'Aggregated directly from the public tender and award endpoints.'}
        </p>
      </section>

      {message ? (
        <div className="rounded-2xl border border-red-100 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
          {message}
        </div>
      ) : null}

      <section className="grid items-start gap-5 md:grid-cols-3">
        <StatCard label="Open Tenders" value={tenders.length} icon={BarChart3} />
        <StatCard label="Published Awards" value={awards.length} icon={Trophy} />
        <StatCard label="Countries" value={byCountry.length} icon={Globe2} />
      </section>

      <section className="grid items-start gap-8 xl:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
        <section className="self-start rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-black tracking-tight">Tender distribution by country</h2>
            <span className="rounded-full bg-slate-100 px-3 py-2 text-[11px] font-bold uppercase tracking-[0.2em] text-slate-600">
              {byCountry.length} regions
            </span>
          </div>
          <div className="mt-5 space-y-3">
            {byCountry.length ? (
              byCountry.map(([country, count], index) => (
                <div key={country} className="self-start rounded-[1.5rem] border border-slate-200 bg-slate-50 px-4 py-4">
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-bold text-slate-700">{country}</span>
                    <span className="text-lg font-black text-slate-950">{count}</span>
                  </div>
                  <div className="mt-3 h-2 rounded-full bg-white">
                    <div
                      className="h-2 rounded-full bg-red-600"
                      style={{ width: `${Math.max((count / Math.max(byCountry[0]?.[1] || 1, 1)) * 100, 8)}%` }}
                    />
                  </div>
                  <p className="mt-2 text-xs uppercase tracking-[0.18em] text-slate-400">Rank {index + 1}</p>
                </div>
              ))
            ) : (
              <p className="rounded-[1.5rem] border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-400">
                {staffView ? 'No organization tender data available.' : 'No public tender data available.'}
              </p>
            )}
          </div>
        </section>

        <section className="self-start rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <p className="text-lg font-black tracking-tight">Latest published awards</p>
            <span className="rounded-full bg-slate-100 px-3 py-2 text-[11px] font-bold uppercase tracking-[0.2em] text-slate-600">
              {latestAwards.length} shown
            </span>
          </div>
          <div className="mt-5 space-y-4">
            {latestAwards.length ? (
              latestAwards.map((award) => (
                <article key={award.id} className="self-start rounded-[1.5rem] border border-slate-200 bg-slate-50 p-4">
                  <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">{award.tender_reference}</p>
                  <p className="mt-2 font-black text-slate-900">{award.tender_title}</p>
                  <div className="mt-3 grid items-start gap-3 sm:grid-cols-2">
                    <MetaItem label="Winner" value={award.winning_company || 'Pending'} />
                    <MetaItem label="Contract" value={award.contract_reference || 'Pending'} />
                  </div>
                  <p className="mt-3 text-xs uppercase tracking-[0.2em] text-slate-400">{formatDate(award.awarded_at)}</p>
                </article>
              ))
            ) : (
              <p className="rounded-[1.5rem] border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-400">
                {staffView ? 'No awards published for your organization.' : 'No awards published.'}
              </p>
            )}
          </div>
        </section>
      </section>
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

function StatCard({ label, value, icon: Icon }) {
  return (
    <article className="self-start rounded-[1.75rem] border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 text-red-600">
        <Icon size={20} />
      </div>
      <p className="mt-5 text-3xl font-black tracking-tight">{value}</p>
      <p className="mt-1 text-sm font-medium text-slate-500">{label}</p>
    </article>
  );
}

function MetaItem({ label, value }) {
  return (
    <div className="self-start rounded-[1rem] border border-slate-200 bg-white px-3 py-3">
      <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">{label}</p>
      <p className="mt-2 text-sm font-medium text-slate-700">{value}</p>
    </div>
  );
}
