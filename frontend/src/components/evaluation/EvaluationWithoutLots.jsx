import { ChevronDown, ChevronUp, Download, Gavel, Unlock } from 'lucide-react';
import { formatDate, formatRelativeTime } from '../../utils';
import { Metric, StatusPill, WorkflowSteps } from './shared';

export default function EvaluationWithoutLots({
  allDocumentsUnlocked,
  committeeComplete,
  detail,
  downloadUnlocked,
  downloadingArchive,
  evaluatedCount,
  expanded,
  liveTender,
  lockedCount,
  myCommitteeRecord,
  myOpeningPermissionRequired,
  onDownloadTender,
  onGrantPermission,
  onOpenNextBid,
  onToggle,
  openBid,
  openingReached,
  renderBidTable,
  tenderLocked,
  workflowStep,
}) {
  return (
    <section className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-start justify-between gap-4 px-6 py-5 text-left transition hover:bg-slate-50"
      >
        <div className="min-w-0">
          <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-slate-500">{detail.reference_number}</p>
          <h2 className="mt-1 text-lg font-medium tracking-tight text-slate-950">{detail.title}</h2>
          <p className="mt-2 text-sm text-slate-500">
            Opens {formatDate(detail.opening_at)} · Ends {detail.evaluation_deadline_at ? formatDate(detail.evaluation_deadline_at) : formatRelativeTime(detail.opening_at)}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          {liveTender ? <StatusPill tone="dark">Live</StatusPill> : null}
          {expanded ? <ChevronUp size={18} className="text-slate-400" /> : <ChevronDown size={18} className="text-slate-400" />}
        </div>
      </button>

      {expanded ? (
        <div className="border-t border-slate-200 px-6 py-6">
          <WorkflowSteps activeStep={workflowStep} />

          <div className="grid gap-4 md:grid-cols-4">
            <Metric label="Bids" value={(detail.bids || []).length} />
            <Metric label="Pending" value={lockedCount} />
            <Metric label="Open Now" value={openBid?.bid_reference || 'None'} />
            <Metric label="Evaluated" value={evaluatedCount} />
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <StatusPill tone={committeeComplete ? 'dark' : 'red'}>
              {committeeComplete ? 'Approved' : 'Pending approval'}
            </StatusPill>
            <StatusPill tone={openingReached ? 'dark' : 'gray'}>
              {openingReached ? 'Opening reached' : 'Tender locked'}
            </StatusPill>
            <StatusPill tone={tenderLocked ? 'dark' : 'gray'}>
              {tenderLocked ? 'Complete' : 'In workflow'}
            </StatusPill>
          </div>

          <div className="mt-5 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={onDownloadTender}
              disabled={!allDocumentsUnlocked || downloadingArchive === `tender-${detail.id}` || !(detail.bids || []).some((bid) => bid.documents?.length)}
              className="inline-flex items-center gap-2 rounded-lg bg-[#E30613] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#B30510] disabled:opacity-50"
            >
              <Download size={16} />
              {downloadingArchive === `tender-${detail.id}` ? 'Preparing ZIP' : 'Download ZIP'}
            </button>
            <button
              type="button"
              onClick={onGrantPermission}
              disabled={!openingReached || !myOpeningPermissionRequired || myCommitteeRecord?.opening_permission_status === 'granted'}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-4 py-3 text-sm font-semibold text-slate-700 transition hover:border-red-200 hover:text-[#E30613] disabled:opacity-50"
            >
              <Unlock size={16} />
              {myCommitteeRecord?.opening_permission_status === 'granted' ? 'Granted' : myOpeningPermissionRequired ? 'Grant Permission' : 'No Permission Needed'}
            </button>
            <button
              type="button"
              onClick={onOpenNextBid}
              disabled={!openingReached || !committeeComplete || tenderLocked}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-3 text-sm font-semibold text-white transition hover:bg-black disabled:opacity-50"
            >
              <Gavel size={16} />
              {tenderLocked ? 'Complete' : 'Open Next Bid'}
            </button>
          </div>

          {!openingReached ? (
            <div className="mt-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-[#E30613]">
              Pending opening time.
            </div>
          ) : null}
          {tenderLocked ? (
            <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
              Evaluation is complete.
            </div>
          ) : null}

          <div className="mt-6">
            {renderBidTable(detail.bids || [], { tenderLocked, downloadUnlocked })}
          </div>
        </div>
      ) : null}
    </section>
  );
}
