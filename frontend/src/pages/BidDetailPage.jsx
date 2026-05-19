import { useEffect, useState } from 'react';
import { Archive, Download, FileText, ShieldCheck, Trophy } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { downloadBidDocumentsArchive, fetchBidDetail } from '../api';
import { formatDate } from '../utils';

export default function BidDetailPage({ currentUser }) {
  const { bidId } = useParams();
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [payload, setPayload] = useState(null);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    async function loadBid() {
      setLoading(true);
      setMessage('');

      try {
        const response = await fetchBidDetail(bidId);
        setPayload(response);
      } catch (error) {
        setMessage(error.message || 'Unable to load bid detail.');
      } finally {
        setLoading(false);
      }
    }

    loadBid();
  }, [bidId]);

  async function handleDownloadAll() {
    setDownloading(true);
    setMessage('');

    try {
      const { blob, filename } = await downloadBidDocumentsArchive(bidId);
      const url = window.URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.URL.revokeObjectURL(url);
    } catch (error) {
      setMessage(error.message || 'Unable to download bid archive.');
    } finally {
      setDownloading(false);
    }
  }

  if (loading) {
    return <LoadingPanel label="Loading bid detail" />;
  }

  if (!payload?.bid) {
    return (
      <div className="rounded-[2rem] border border-dashed border-slate-200 bg-white px-6 py-16 text-center text-slate-400">
        {message || 'Bid record not found.'}
      </div>
    );
  }

  const { bid, tender } = payload;
  const backTarget = currentUser?.role === 'supplier' ? '/supplier' : '/evaluations';

  return (
    <div className="space-y-8">
      <Link to={backTarget} className="inline-flex items-center gap-2 text-sm font-bold text-red-600 hover:underline">
        Back to workspace
      </Link>

      <section className="rounded-[2rem] bg-white p-8 shadow-sm">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.3em] text-red-600">{bid.bid_reference}</p>
            <h1 className="mt-3 text-4xl font-black tracking-tight">{bid.company_name || bid.supplier_name}</h1>
            <p className="mt-3 text-slate-500">
              Submission for {tender?.title} ({tender?.reference_number})
            </p>
            <div className="mt-4 flex flex-wrap gap-2 text-sm">
              <span className="rounded-full bg-slate-100 px-3 py-1 font-bold text-slate-700">
                Tender status: {tender?.effective_status?.replace(/_/g, ' ') || tender?.status?.replace(/_/g, ' ')}
              </span>
              {tender?.award ? (
                <span className="rounded-full bg-emerald-100 px-3 py-1 font-bold text-emerald-700">
                  Awarded
                </span>
              ) : null}
            </div>
          </div>
          <button
            type="button"
            onClick={handleDownloadAll}
            disabled={downloading || !bid.documents?.length}
            className="inline-flex items-center justify-center gap-2 rounded-2xl bg-slate-900 px-5 py-4 text-sm font-bold text-white transition hover:bg-black disabled:opacity-50"
          >
            <Archive size={18} />
            {downloading ? 'Preparing archive...' : 'Download All Documents'}
          </button>
        </div>
      </section>

      {message ? (
        <div className="rounded-2xl border border-red-100 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
          {message}
        </div>
      ) : null}

      <div className="grid gap-8 xl:grid-cols-[1.15fr_0.85fr]">
        <section className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-xl font-black tracking-tight">Bid summary</h2>
          <div className="mt-6 grid gap-5 md:grid-cols-2">
            <Detail label="Company" value={bid.company_name} />
            <Detail label="Contact Email" value={bid.contact_email} />
            <Detail label="Contact Phone" value={bid.contact_phone} />
            <Detail label="Submitted At" value={formatDate(bid.submitted_at)} />
            <Detail label="Status" value={bid.status?.replace(/_/g, ' ')} />
            <Detail label="Tender Status" value={tender?.effective_status?.replace(/_/g, ' ') || tender?.status?.replace(/_/g, ' ')} />
            <Detail label="Tender" value={tender?.title} />
            <Detail label="Lot" value={bid.lot_title ? `${bid.lot_number} - ${bid.lot_title}` : 'Whole tender submission'} />
          </div>

          <h3 className="mt-8 text-lg font-black tracking-tight">Submitted documents</h3>
          <div className="mt-4 space-y-3">
            {bid.documents?.length ? (
              bid.documents.map((document) => (
                <a
                  key={document.id}
                  href={document.file_url}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center justify-between rounded-[1.5rem] border border-slate-200 p-4 transition hover:border-red-200"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-red-50 text-red-600">
                      <FileText size={20} />
                    </div>
                    <div>
                      <p className="font-bold text-slate-900">{document.file_name}</p>
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        <p className="text-sm text-slate-500">{document.document_type}</p>
                        <ScanBadge status={document.virus_scan_status} />
                      </div>
                    </div>
                  </div>
                  <Download size={18} className="text-slate-400" />
                </a>
              ))
            ) : (
              <p className="rounded-[1.5rem] border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-400">
                No documents uploaded for this bid.
              </p>
            )}
          </div>
        </section>

        <aside className="space-y-6">
          <section className="rounded-[2rem] bg-slate-900 p-6 text-white shadow-xl">
            <div className="flex items-center gap-3">
              <ShieldCheck className="text-red-400" size={20} />
              <h2 className="text-lg font-black tracking-tight">Evaluation</h2>
            </div>
            {bid.evaluation ? (
              <div className="mt-5 space-y-4">
                <div className="rounded-[1.5rem] bg-white/10 p-4">
                  <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-slate-300">Total Score</p>
                  <p className="mt-2 text-4xl font-black text-red-300">{bid.evaluation.total_score}</p>
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  <DetailDark label="Compliance" value={bid.evaluation.compliance_score} />
                  <DetailDark label="Technical" value={bid.evaluation.technical_score} />
                  <DetailDark label="Financial" value={bid.evaluation.financial_score} />
                  <DetailDark label="Weighted" value={bid.evaluation.weighted_score} />
                </div>
                <DetailDark label="Recommendation" value={bid.evaluation.recommendation?.replace(/_/g, ' ')} />
                <DetailDark label="Evaluated By" value={bid.evaluation.evaluated_by_name} />
                <DetailDark label="Notes" value={bid.evaluation.notes || 'No notes provided.'} />
                {bid.evaluation.evaluated_file_url ? (
                  <a
                    href={bid.evaluation.evaluated_file_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-2 text-sm font-bold text-red-300 hover:text-red-200"
                  >
                    <FileText size={16} />
                    {bid.evaluation.evaluated_file_name || 'Download evaluated file'}
                  </a>
                ) : null}
              </div>
            ) : (
              <p className="mt-5 text-sm text-slate-300">This bid has not been evaluated yet.</p>
            )}
          </section>

          {tender?.award ? (
            <section className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
              <div className="flex items-center gap-3">
                <Trophy className="text-red-600" size={20} />
                <h2 className="text-lg font-black tracking-tight">Award & Contract</h2>
              </div>
              <div className="mt-5 space-y-4">
                <Detail label="Winning Company" value={tender.award.winning_company} />
                <Detail label="Contract Reference" value={tender.award.contract_reference || 'Not set'} />
                <Detail label="Contract Status" value={tender.award.contract_status?.replace(/_/g, ' ')} />
                <Detail label="Progress" value={`${tender.award.contract_progress_percent || 0}%`} />
              </div>
              <div className="mt-6 rounded-[1.5rem] border border-emerald-200 bg-emerald-50 p-5">
                <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-emerald-700">Next Step</p>
                <h3 className="mt-2 text-lg font-black text-emerald-950">
                  {tender.award.contract_status === 'draft'
                    ? 'Review the contract details and prepare for activation'
                    : tender.award.contract_status === 'active'
                      ? 'Start contract execution and complete the first milestones'
                      : tender.award.contract_status === 'in_progress'
                        ? 'Keep updating milestone completion'
                        : 'The contract lifecycle is complete'}
                </h3>
                <p className="mt-2 text-sm text-emerald-900/80">
                  {currentUser?.role === 'supplier'
                    ? 'As the winning supplier, this is the workflow you should follow with the awarded tender.'
                    : 'This is the post-award workflow for the winning bid and its contract milestones.'}
                </p>
                <div className="mt-4 h-3 overflow-hidden rounded-full bg-white">
                  <div
                    className="h-full rounded-full bg-emerald-500 transition-all"
                    style={{ width: `${tender.award.contract_progress_percent || 0}%` }}
                  />
                </div>
                <div className="mt-3 grid gap-2 text-xs font-bold uppercase tracking-[0.2em] text-emerald-800 md:grid-cols-4">
                  {['draft', 'active', 'in_progress', 'completed'].map((step) => (
                    <span
                      key={step}
                      className={`rounded-full px-3 py-2 text-center ${tender.award.contract_status === step ? 'bg-emerald-700 text-white' : 'bg-white/70 text-emerald-700'}`}
                    >
                      {step.replace(/_/g, ' ')}
                    </span>
                  ))}
                </div>
              </div>
              <div className="mt-6">
                <h3 className="text-sm font-black uppercase tracking-[0.25em] text-slate-400">Milestones</h3>
                <div className="mt-4 space-y-3">
                  {tender.award.milestones?.length ? (
                    tender.award.milestones.map((milestone) => (
                      <div key={milestone.id} className="rounded-[1.5rem] bg-slate-50 p-4">
                        <div className="flex items-start justify-between gap-4">
                          <div>
                            <p className="font-bold text-slate-900">{milestone.title}</p>
                            <p className="mt-1 text-sm text-slate-500">Due {milestone.due_date || 'Not scheduled'}</p>
                          </div>
                          <span className={`rounded-full px-3 py-1 text-[11px] font-bold uppercase tracking-[0.25em] ${milestone.is_completed ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                            {milestone.is_completed ? 'Completed' : 'Open'}
                          </span>
                        </div>
                        <p className="mt-3 text-sm text-slate-600">{milestone.notes || 'No notes recorded.'}</p>
                      </div>
                    ))
                  ) : (
                    <p className="rounded-[1.5rem] border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-400">
                      No contract milestones have been added yet.
                    </p>
                  )}
                </div>
              </div>
            </section>
          ) : null}
        </aside>
      </div>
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

function Detail({ label, value }) {
  return (
    <div className="rounded-[1.5rem] bg-slate-50 p-4">
      <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">{label}</p>
      <p className="mt-2 text-sm font-medium text-slate-700">{value || 'Not available'}</p>
    </div>
  );
}

function DetailDark({ label, value }) {
  return (
    <div className="rounded-[1.5rem] bg-white/10 p-4">
      <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-slate-300">{label}</p>
      <p className="mt-2 text-sm font-medium text-white">{value || 'Not available'}</p>
    </div>
  );
}

function ScanBadge({ status }) {
  const normalized = status || 'pending';
  const classes = normalized === 'clean'
    ? 'bg-emerald-100 text-emerald-700'
    : normalized === 'flagged'
      ? 'bg-red-100 text-red-700'
      : 'bg-amber-100 text-amber-700';
  return (
    <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.2em] ${classes}`}>
      Scan {normalized}
    </span>
  );
}
