import { useEffect, useMemo, useState } from 'react';
import { ExternalLink, Globe2, Send, Trophy } from 'lucide-react';
import { Link } from 'react-router-dom';
import { fetchSupplierDashboard } from '../api';
import { formatDate } from '../utils';

export default function SupplierHomePage({ currentUser }) {
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [dashboard, setDashboard] = useState(null);

  useEffect(() => {
    async function loadDashboard() {
      setLoading(true);
      setMessage('');

      try {
        const payload = await fetchSupplierDashboard();
        setDashboard(payload);
      } catch (error) {
        setMessage(error.message || 'Unable to load supplier dashboard.');
      } finally {
        setLoading(false);
      }
    }

    loadDashboard();
  }, []);

  const bids = dashboard?.bids || [];
  const stats = useMemo(() => {
    return {
      total: bids.length,
      awarded: bids.filter((bid) => bid.status === 'awarded').length,
      review: bids.filter((bid) => bid.status === 'under_review').length,
      shortlisted: bids.filter((bid) => bid.status === 'shortlisted').length,
    };
  }, [bids]);
  const awardedBids = bids.filter((bid) => bid.status === 'awarded' && bid.tender_award);

  if (loading) {
    return <LoadingPanel label="Loading supplier dashboard" />;
  }

  return (
    <div className="space-y-8">
      <section className="rounded-[2rem] bg-slate-900 px-8 py-10 text-white shadow-xl">
        <p className="text-[11px] font-bold uppercase tracking-[0.3em] text-red-300">Supplier Workspace</p>
        <h1 className="mt-3 text-4xl font-black tracking-tight">
          Welcome, {currentUser?.company_name || currentUser?.full_name}
        </h1>
        <p className="mt-3 max-w-2xl text-slate-300">
          Your dashboard is now live against the supplier API. Track submissions, scores, and tender activity here.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            to="/transparency"
            className="inline-flex items-center gap-2 rounded-2xl bg-white px-5 py-4 text-sm font-bold text-slate-900 transition hover:bg-slate-100"
          >
            <Globe2 size={18} />
            Browse Open Tenders
          </Link>
          <Link
            to="/settings/account"
            className="inline-flex items-center gap-2 rounded-2xl border border-white/15 px-5 py-4 text-sm font-bold text-white transition hover:bg-white/10"
          >
            Account Settings
          </Link>
          <Link
            to="/complaints"
            className="inline-flex items-center gap-2 rounded-2xl border border-white/15 px-5 py-4 text-sm font-bold text-white transition hover:bg-white/10"
          >
            Send Complaint
          </Link>
        </div>
      </section>

      {message ? (
        <div className="rounded-2xl border border-red-100 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
          {message}
        </div>
      ) : null}

      <section className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Submitted Bids" value={stats.total} />
        <StatCard label="Under Review" value={stats.review} />
        <StatCard label="Shortlisted" value={stats.shortlisted} />
        <StatCard label="Awarded" value={stats.awarded} />
      </section>

      {awardedBids.length ? (
        <section className="rounded-[2rem] border border-emerald-200 bg-emerald-50 p-6 shadow-sm">
          <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-emerald-700">Next Step</p>
          <h2 className="mt-2 text-2xl font-black tracking-tight text-emerald-950">Awarded bid workflows</h2>
          <p className="mt-2 max-w-3xl text-sm text-emerald-900/80">
            Each awarded bid shows its own contract status, progress, and milestone situation.
          </p>
          <div className="mt-5 grid gap-4 lg:grid-cols-2">
            {awardedBids.map((bid) => {
              const award = bid.tender_award || {};
              const milestoneCount = award.milestones?.length || 0;
              const completedCount = (award.milestones || []).filter((milestone) => milestone.is_completed).length;
              const situation = getAwardSituation(award);
              return (
                <article key={bid.id} className="rounded-[1.5rem] border border-emerald-200 bg-white p-5">
                  <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-emerald-700">{bid.bid_reference}</p>
                      <h3 className="mt-2 text-lg font-black text-emerald-950">{bid.tender_title}</h3>
                      <p className="mt-1 text-sm text-emerald-900/70">
                        {bid.lot_title ? `${bid.lot_number} - ${bid.lot_title}` : 'Whole tender'}
                      </p>
                    </div>
                    <span className="rounded-full bg-emerald-100 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.2em] text-emerald-700">
                      {award.contract_status?.replace(/_/g, ' ') || 'draft'}
                    </span>
                  </div>
                  <p className="mt-4 text-sm font-semibold text-slate-700">{situation}</p>
                  <div className="mt-4 h-3 overflow-hidden rounded-full bg-emerald-100">
                    <div
                      className="h-full rounded-full bg-emerald-600 transition-all"
                      style={{ width: `${Math.max(0, Math.min(100, award.contract_progress_percent || 0))}%` }}
                    />
                  </div>
                  <p className="mt-3 text-xs font-bold uppercase tracking-[0.2em] text-emerald-800">
                    {award.contract_progress_percent || 0}% complete · {completedCount}/{milestoneCount} milestones
                  </p>
                  <Link
                    to={`/bids/${bid.id}`}
                    className="mt-4 inline-flex items-center gap-2 rounded-2xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white transition hover:bg-emerald-800"
                  >
                    <Trophy size={18} />
                    Open Bid Detail
                  </Link>
                </article>
              );
            })}
          </div>
        </section>
      ) : null}

      <section className="overflow-hidden rounded-[2rem] border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-6 py-5">
          <p className="text-lg font-black tracking-tight">Your bid submissions</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px] text-left">
            <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">
              <tr>
                <th className="px-6 py-4">Bid</th>
                <th className="px-6 py-4">Tender</th>
                <th className="px-6 py-4">Lot</th>
                <th className="px-6 py-4">Submitted</th>
                <th className="px-6 py-4">Tender Status</th>
                <th className="px-6 py-4">Status</th>
                <th className="px-6 py-4">Evaluation</th>
                <th className="px-6 py-4">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {bids.length ? (
                bids.map((bid) => (
                  <tr key={bid.id}>
                    <td className="px-6 py-5">
                      <p className="font-black">{bid.bid_reference}</p>
                      <p className="mt-1 text-sm text-slate-500">{bid.company_name || bid.supplier_name}</p>
                    </td>
                    <td className="px-6 py-5">
                      <p className="font-medium text-slate-700">{bid.tender_title}</p>
                      <p className="mt-1 text-xs uppercase tracking-[0.2em] text-slate-400">{bid.tender_reference}</p>
                    </td>
                    <td className="px-6 py-5 text-sm text-slate-500">
                      {bid.lot_title ? `${bid.lot_number} - ${bid.lot_title}` : 'Whole tender'}
                    </td>
                    <td className="px-6 py-5 text-sm text-slate-500">{formatDate(bid.submitted_at)}</td>
                    <td className="px-6 py-5">
                      <span className="rounded-full bg-amber-50 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.25em] text-amber-700">
                        {bid.tender_status?.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="px-6 py-5">
                      <span className="rounded-full bg-slate-100 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.25em] text-slate-600">
                        {bid.status?.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="px-6 py-5">
                      {bid.evaluation ? (
                        <div className="space-y-1">
                          <p className="text-sm font-bold text-slate-900">Score {bid.evaluation.total_score}</p>
                          <p className="text-xs uppercase tracking-[0.2em] text-slate-400">
                            {bid.evaluation.recommendation?.replace(/_/g, ' ')}
                          </p>
                        </div>
                      ) : (
                        <span className="text-sm text-slate-400">Pending review</span>
                      )}
                    </td>
                    <td className="px-6 py-5">
                      <div className="flex gap-3">
                        <Link
                          to={`/bids/${bid.id}`}
                          className="rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold text-slate-700 transition hover:border-red-200 hover:text-red-600"
                        >
                          Open Bid
                        </Link>
                        {bid.public_slug ? (
                          <Link
                            to={`/transparency/${bid.public_slug}`}
                            className="inline-flex items-center gap-2 text-sm font-bold text-red-600"
                          >
                            Public Tender
                            <ExternalLink size={14} />
                          </Link>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan="8" className="px-6 py-16 text-center text-slate-400">
                    No bids submitted yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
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

function StatCard({ label, value }) {
  return (
    <article className="rounded-[1.75rem] border border-slate-200 bg-white p-6 shadow-sm">
      <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">{label}</p>
      <p className="mt-3 text-3xl font-black tracking-tight">{value}</p>
    </article>
  );
}

function getAwardSituation(award) {
  const status = award?.contract_status || 'draft';
  const milestones = award?.milestones || [];
  const completedCount = milestones.filter((milestone) => milestone.is_completed).length;
  if (status === 'completed') {
    return 'Contract is complete.';
  }
  if (!milestones.length) {
    return status === 'draft'
      ? 'Award recorded. Waiting for contract setup and milestones.'
      : 'Contract has started. Waiting for milestones to be added.';
  }
  if (status === 'draft') {
    return 'Award recorded. Contract is still in draft.';
  }
  if (completedCount === milestones.length) {
    return 'All milestones are complete. Waiting for contract closeout.';
  }
  return `${milestones.length - completedCount} milestone${milestones.length - completedCount === 1 ? '' : 's'} remaining.`;
}
