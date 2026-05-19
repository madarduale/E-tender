import { ChevronDown, ChevronUp, Download, Unlock } from 'lucide-react';
import { formatDate, formatRelativeTime } from '../../utils';
import { Metric, StatusPill, WorkflowSteps } from './shared';

export default function EvaluationWithLots({
  committeeComplete,
  detail,
  downloadUnlocked,
  downloadingArchive,
  evaluatedCount,
  expanded,
  liveTender,
  lockedCount,
  lotGroups,
  lotIsExpanded,
  onDownloadLot,
  onDownloadTender,
  onOpenAllLots,
  onOpenLot,
  onToggle,
  onToggleLot,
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
          <StatusPill tone="gray">{lotGroups.length} lots</StatusPill>
          {liveTender ? <StatusPill tone="dark">Live</StatusPill> : null}
          {expanded ? <ChevronUp size={18} className="text-slate-400" /> : <ChevronDown size={18} className="text-slate-400" />}
        </div>
      </button>

      {expanded ? (
        <div className="border-t border-slate-200 px-6 py-6">
          <WorkflowSteps activeStep={workflowStep} />

          <div className="grid gap-4 md:grid-cols-4">
            <Metric label="Lots" value={lotGroups.length} />
            <Metric label="Bids" value={(detail.bids || []).length} />
            <Metric label="Pending" value={lockedCount} />
            <Metric label="Evaluated" value={evaluatedCount} />
          </div>

          <div className="mt-5 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={onDownloadTender}
              disabled={!downloadUnlocked || downloadingArchive === `tender-${detail.id}` || !(detail.bids || []).some((bid) => bid.documents?.length)}
              className="inline-flex items-center gap-2 rounded-lg bg-[#E30613] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#B30510] disabled:opacity-50"
            >
              <Download size={16} />
              {downloadingArchive === `tender-${detail.id}` ? 'Preparing ZIP' : 'Download Tender ZIP'}
            </button>
            <button
              type="button"
              onClick={onOpenAllLots}
              disabled={!openingReached || !committeeComplete || tenderLocked}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-3 text-sm font-semibold text-white transition hover:bg-black disabled:opacity-50"
            >
              <Unlock size={16} />
              Unlock All Lots
            </button>
          </div>

          <div className="mt-6 space-y-4">
            {lotGroups.length ? lotGroups.map(({ lot, bids }) => {
              const lotExpanded = lotIsExpanded(detail.id, lot.id);
              const lotArchiveKey = `lot-${detail.id}-${lot.id}`;
              const lotTerminal = ['awarded', 'closed', 'cancelled'].includes(lot.status);
              const lotPendingLocked = bids.some((bid) => !bid.is_open_for_evaluation && !bid.evaluation);
              const lotEvaluatedCount = bids.filter((bid) => bid.evaluation).length;
              const lotDownloadDisabled = !downloadUnlocked || lotPendingLocked || !bids.some((bid) => bid.documents?.length) || downloadingArchive === lotArchiveKey;

              return (
                <div key={lot.id} className="overflow-hidden rounded-lg border border-slate-200 bg-white">
                  <button
                    type="button"
                    onClick={() => onToggleLot(detail.id, lot.id)}
                    className="flex w-full flex-col gap-3 bg-slate-50 px-5 py-4 text-left transition hover:bg-slate-100 md:flex-row md:items-center md:justify-between"
                  >
                    <div className="min-w-0">
                      <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-[#E30613]">Lot {lot.lot_number}</p>
                      <h3 className="mt-1 truncate text-base font-medium text-slate-950">{lot.title}</h3>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusPill tone={lotTerminal ? 'dark' : lotPendingLocked ? 'red' : 'gray'}>
                        {lotTerminal ? lot.status?.replace(/_/g, ' ') : lotPendingLocked ? 'Pending' : 'Unlocked'}
                      </StatusPill>
                      <StatusPill tone="gray">{bids.length} bids</StatusPill>
                      <StatusPill tone="gray">{lotEvaluatedCount} done</StatusPill>
                      {lotExpanded ? <ChevronUp size={18} className="text-slate-400" /> : <ChevronDown size={18} className="text-slate-400" />}
                    </div>
                  </button>

                  {lotExpanded ? (
                    <div className="space-y-4 p-4">
                      <div className="flex flex-wrap gap-3">
                        <button
                          type="button"
                          onClick={() => onOpenLot(detail.id, lot.id)}
                          disabled={!openingReached || !committeeComplete || tenderLocked || lotTerminal || !lotPendingLocked || !bids.length}
                          className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-3 text-sm font-semibold text-white transition hover:bg-black disabled:opacity-50"
                        >
                          <Unlock size={16} />
                          {lotTerminal ? 'Lot Complete' : lotPendingLocked ? 'Unlock This Lot' : 'Lot Unlocked'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onDownloadLot(detail.id, lot.id)}
                          disabled={lotDownloadDisabled}
                          className="inline-flex items-center gap-2 rounded-lg bg-[#E30613] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#B30510] disabled:opacity-50"
                        >
                          <Download size={16} />
                          {downloadingArchive === lotArchiveKey ? 'Preparing ZIP' : 'Download Lot ZIP'}
                        </button>
                      </div>
                      {renderBidTable(bids, { tenderLocked, downloadUnlocked })}
                    </div>
                  ) : null}
                </div>
              );
            }) : (
              <div className="rounded-lg border border-dashed border-slate-200 px-6 py-12 text-center text-sm text-slate-500">
                No lots are configured for this tender.
              </div>
            )}
          </div>
        </div>
      ) : null}
    </section>
  );
}
