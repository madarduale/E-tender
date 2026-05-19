import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Download,
  Filter,
  Gavel,
  LockKeyhole,
  RefreshCw,
  Search,
  ShieldCheck,
  Unlock,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import {
  createMilestone,
  downloadBidDocumentsArchive,
  downloadTenderDocumentsArchive,
  downloadTenderLotDocumentsArchive,
  evaluateBid,
  fetchTenderStatistics,
  fetchTenders,
  openNextTenderBid,
  updateBidStatus,
  updateMilestone,
  updateTenderOpenPermission,
  upsertAward,
} from '../api';
import { hasCommitteeRolePermission, hasUserPermission } from '../permissions';
import { notify } from '../toast';
import { formatDate, formatRelativeTime, matchesDateTimeRange } from '../utils';
import { FORM_CONTROL_CLASS, FORM_TEXTAREA_CLASS } from '../ui';
import EvaluationWithLots from '../components/evaluation/EvaluationWithLots';
import EvaluationWithoutLots from '../components/evaluation/EvaluationWithoutLots';
import PaginationBar from '../components/PaginationBar';

const BID_STATUS_OPTIONS = [
  { value: 'under_review', label: 'Under review' },
  { value: 'shortlisted', label: 'Shortlisted' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'awarded', label: 'Awarded' },
];

const CONTRACT_STATUS_OPTIONS = [
  { value: 'draft', label: 'Draft' },
  { value: 'active', label: 'Active' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'completed', label: 'Completed' },
  { value: 'on_hold', label: 'On hold' },
];

function createEmptyDraft() {
  return {
    compliance_score: '',
    technical_score: '',
    financial_score: '',
    recommendation: '',
    notes: '',
    evaluated_file: null,
  };
}

function createEmptyContractForm() {
  return {
    lot: '',
    winning_bid: '',
    contract_reference: '',
    contract_status: 'draft',
    contract_progress_percent: 0,
    decision_notes: '',
  };
}

function createEmptyMilestoneForm() {
  return {
    title: '',
    due_date: '',
    notes: '',
    is_completed: false,
  };
}

function tenderUsesLots(detail) {
  return Boolean(detail?.lots_enabled || detail?.use_lots || detail?.lots?.length);
}

function findAwardForLot(detail, lotId) {
  const awards = getTenderAwardRecords(detail);
  if (!tenderUsesLots(detail)) {
    return detail?.award || awards[0] || null;
  }
  const selectedLot = String(lotId || awards[0]?.lot || '');
  return awards.find((award) => String(award.lot) === selectedLot) || awards[0] || null;
}

function buildContractForm(detail, preferredLot = '') {
  const award = findAwardForLot(detail, preferredLot);
  return {
    lot: String(award?.lot || ''),
    winning_bid: String(award?.winning_bid || ''),
    contract_reference: award?.contract_reference || '',
    contract_status: award?.contract_status || 'draft',
    contract_progress_percent: award?.contract_progress_percent ?? 0,
    decision_notes: award?.decision_notes || '',
  };
}

function getTenderAwardRecords(detail) {
  if (detail?.awards?.length) {
    return detail.awards;
  }
  return detail?.award ? [detail.award] : [];
}

function findBidById(details, bidId) {
  for (const detail of details || []) {
    const match = (detail.bids || []).find((bid) => String(bid.id) === String(bidId));
    if (match) {
      return match;
    }
  }
  return null;
}

function isDownloadUnlocked(detail, committeeComplete) {
  const openingReached = detail.opening_at ? new Date(detail.opening_at).getTime() <= Date.now() : false;
  return openingReached && committeeComplete && !['awarded', 'no_awarded'].includes(detail.status);
}

function groupBidsByLot(detail) {
  const lots = detail.lots || [];
  if (!lots.length) {
    return [];
  }
  return lots.map((lot) => ({
    lot,
    bids: (detail.bids || []).filter((bid) => String(bid.lot_id) === String(lot.id)),
  }));
}

function isTenderEvaluationLive(detail, rolePermissions) {
  if (detail.status !== 'evaluation') {
    return false;
  }
  const openingReached = detail.opening_at ? new Date(detail.opening_at).getTime() <= Date.now() : false;
  if (!openingReached) {
    return false;
  }
  const requiredOpeningPermissionMembers = (detail.committee_members || []).filter((member) =>
    hasCommitteeRolePermission(rolePermissions, member.role, 'grant_opening_permission'),
  );
  const committeeComplete =
    requiredOpeningPermissionMembers.length === 0 ||
    requiredOpeningPermissionMembers.every((member) => member.opening_permission_status === 'granted');
  return committeeComplete && (detail.bids || []).length > 0;
}

function getEvaluationWorkflowStep({ openingReached, committeeComplete, evaluatedCount, totalBids, tenderLocked }) {
  if (tenderLocked) {
    return 4;
  }
  if (!openingReached || !committeeComplete) {
    return 1;
  }
  if (!evaluatedCount) {
    return 2;
  }
  if (evaluatedCount < totalBids) {
    return 3;
  }
  return 4;
}

function getNextEvaluationAction({ openingReached, committeeComplete, evaluatedCount, totalBids, pendingCount, tenderLocked }) {
  if (tenderLocked) {
    return 'Complete';
  }
  if (!openingReached) {
    return 'Pending opening';
  }
  if (!committeeComplete) {
    return 'Pending approval';
  }
  if (pendingCount > 0) {
    return 'Open next';
  }
  if (evaluatedCount < totalBids) {
    return 'Evaluate bids';
  }
  return 'Complete';
}

export default function EvaluationPage({ currentUser }) {
  const navigate = useNavigate();
  const adminWorkflowOnly = ['admin', 'super_admin'].includes(currentUser?.role);
  const [loading, setLoading] = useState(true);
  const [message, setMessageState] = useState('');
  const [tenders, setTenders] = useState([]);
  const [details, setDetails] = useState([]);
  const [selectedTenderId, setSelectedTenderId] = useState('all');
  const [search, setSearch] = useState('');
  const [openingFrom, setOpeningFrom] = useState('');
  const [openingTo, setOpeningTo] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(4);
  const [expandedTenderId, setExpandedTenderId] = useState('');
  const [activeBid, setActiveBid] = useState(null);
  const [savingEvaluation, setSavingEvaluation] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [statusDraft, setStatusDraft] = useState('under_review');
  const [draft, setDraft] = useState(createEmptyDraft());
  const [contractDraft, setContractDraft] = useState(createEmptyContractForm());
  const [milestoneDraft, setMilestoneDraft] = useState(createEmptyMilestoneForm());
  const [savingContract, setSavingContract] = useState(false);
  const [savingMilestone, setSavingMilestone] = useState(false);
  const [showRepublishPrompt, setShowRepublishPrompt] = useState(false);
  const [republishPromptTender, setRepublishPromptTender] = useState(null);
  const [handledRepublishTenderId, setHandledRepublishTenderId] = useState('');
  const [downloadingArchive, setDownloadingArchive] = useState('');
  const [expandedLots, setExpandedLots] = useState({});
  const [contractLotByTender, setContractLotByTender] = useState({});

  function setMessage(nextMessage, tone) {
    setMessageState('');
    if (!nextMessage) {
      return;
    }
    const lowered = String(nextMessage).toLowerCase();
    const inferredTone = tone || (
      lowered.includes('unable') || lowered.includes('error') || lowered.includes('failed')
        ? 'error'
        : lowered.includes('choose') || lowered.includes('fill') || lowered.includes('locked')
          ? 'warning'
          : 'success'
    );
    notify(nextMessage, inferredTone);
  }

  const loadQueue = useCallback(async ({ silent = false } = {}) => {
    if (!silent) {
      setLoading(true);
      setMessage('');
    }

    try {
      const tenderList = await fetchTenders();
      setTenders(tenderList || []);

      const statsList = await Promise.all(
        (tenderList || []).map((tender) => fetchTenderStatistics(tender.id).catch(() => null)),
      );
      setDetails(statsList.filter(Boolean));
    } catch (error) {
      if (!silent) {
        setMessage(error.message || 'Unable to load evaluation queue.');
      }
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  const visibleTenders = useMemo(() => {
    const readyDetails = details.filter((detail) => (detail.opening_at ? new Date(detail.opening_at).getTime() <= Date.now() : false));
    const searchedDetails = readyDetails.filter((detail) => {
      const matchesTender = selectedTenderId === 'all' || String(detail.id) === String(selectedTenderId);
      const needle = search.trim().toLowerCase();
      const matchesSearch = !needle
        || detail.title?.toLowerCase().includes(needle)
        || detail.reference_number?.toLowerCase().includes(needle);
      const matchesOpeningRange = (!openingFrom && !openingTo)
        || matchesDateTimeRange(detail.opening_at, openingFrom, openingTo);
      return matchesTender && matchesSearch && matchesOpeningRange;
    });
    return searchedDetails;
  }, [details, openingFrom, openingTo, search, selectedTenderId]);

  useEffect(() => {
    setPage(1);
  }, [selectedTenderId, search, openingFrom, openingTo, pageSize]);

  const totalPages = Math.max(Math.ceil(visibleTenders.length / pageSize), 1);

  useEffect(() => {
    if (page > totalPages) {
      setPage(totalPages);
    }
  }, [page, totalPages]);

  const paginatedVisibleTenders = useMemo(() => {
    const startIndex = (page - 1) * pageSize;
    return visibleTenders.slice(startIndex, startIndex + pageSize);
  }, [page, pageSize, visibleTenders]);

  useEffect(() => {
    if (showRepublishPrompt) {
      return;
    }
    const eligibleTender = visibleTenders.find((detail) =>
      detail?.status === 'no_awarded'
      && !(detail?.awards || []).length
      && ['super_admin', 'admin', 'source_leader', 'procurement_officer'].includes(currentUser?.role)
      && String(handledRepublishTenderId) !== String(detail.id),
    );
    if (eligibleTender) {
      setRepublishPromptTender(eligibleTender);
      setShowRepublishPrompt(true);
    }
  }, [currentUser?.role, handledRepublishTenderId, showRepublishPrompt, visibleTenders]);

  useEffect(() => {
    if (!visibleTenders.length) {
      setExpandedTenderId('');
      return;
    }
    if (!expandedTenderId || !visibleTenders.some((detail) => String(detail.id) === String(expandedTenderId))) {
      setExpandedTenderId(String(visibleTenders[0].id));
    }
  }, [expandedTenderId, visibleTenders]);

  const livePollingEnabled = useMemo(
    () => visibleTenders.some((detail) => isTenderEvaluationLive(detail, currentUser?.organization?.role_permissions)),
    [currentUser?.organization?.role_permissions, visibleTenders],
  );

  useEffect(() => {
    if (!livePollingEnabled) {
      return undefined;
    }
    const timer = window.setInterval(() => {
      loadQueue({ silent: true });
    }, 7000);
    return () => window.clearInterval(timer);
  }, [livePollingEnabled, loadQueue]);

  useEffect(() => {
    if (!activeBid) {
      return;
    }
    const latestBid = findBidById(details, activeBid.id);
    if (latestBid && latestBid !== activeBid) {
      setActiveBid(latestBid);
      if (latestBid.evaluation) {
        setStatusDraft(latestBid.status || 'under_review');
      }
    }
  }, [activeBid, details]);

  const activeTender = useMemo(() => {
    if (!activeBid) {
      return null;
    }
    return details.find((detail) => (detail.bids || []).some((bid) => String(bid.id) === String(activeBid.id))) || null;
  }, [activeBid, details]);
  const activeTenderLocked = ['awarded', 'no_awarded'].includes(activeTender?.status);
  const expandedTenderDetail = useMemo(
    () => visibleTenders.find((detail) => String(detail.id) === String(expandedTenderId)) || null,
    [expandedTenderId, visibleTenders],
  );
  const expandedAwards = getTenderAwardRecords(expandedTenderDetail);
  const selectedContractLot = expandedTenderDetail
    ? String(contractLotByTender[expandedTenderDetail.id] || expandedAwards[0]?.lot || '')
    : '';
  const expandedAward = findAwardForLot(expandedTenderDetail, selectedContractLot);
  const canManageAwardWorkflow = Boolean(
    hasUserPermission(currentUser, 'award_tenders', false)
    || hasUserPermission(currentUser, 'manage_contracts', false)
    || hasUserPermission(currentUser, 'manage_milestones', false)
  );

  const canUpdateBidStatus = Boolean(hasUserPermission(currentUser, 'evaluate_bids', false));

  function getRequiredOpeningPermissionMembers(detail) {
    return (detail.committee_members || []).filter((member) =>
      hasCommitteeRolePermission(currentUser?.organization?.role_permissions, member.role, 'grant_opening_permission'),
    );
  }

  function openEvaluation(bid) {
    setActiveBid(bid);
    setStatusDraft(bid.status || 'under_review');
    setDraft(createEmptyDraft());
  }

  async function downloadArchive(kind, id, extraId = null) {
    const archiveKey = extraId ? `${kind}-${id}-${extraId}` : `${kind}-${id}`;
    setDownloadingArchive(archiveKey);
    setMessage('');
    try {
      let archivePayload;
      if (kind === 'tender') {
        archivePayload = await downloadTenderDocumentsArchive(id);
      } else if (kind === 'lot') {
        archivePayload = await downloadTenderLotDocumentsArchive(id, extraId);
      } else {
        archivePayload = await downloadBidDocumentsArchive(id);
      }
      const { blob, filename } = archivePayload;
      const url = window.URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.URL.revokeObjectURL(url);
      setMessage('Document archive is ready.');
    } catch (error) {
      setMessage(error.message || 'Unable to download document archive.');
    } finally {
      setDownloadingArchive('');
    }
  }

  useEffect(() => {
    if (!expandedTenderDetail) {
      return;
    }
    const awards = getTenderAwardRecords(expandedTenderDetail);
    const selectedLot = String(contractLotByTender[expandedTenderDetail.id] || awards[0]?.lot || '');
    if (selectedLot && String(contractLotByTender[expandedTenderDetail.id] || '') !== selectedLot) {
      setContractLotByTender((prev) => ({ ...prev, [expandedTenderDetail.id]: selectedLot }));
    }
    setContractDraft(buildContractForm(expandedTenderDetail, selectedLot));
    setMilestoneDraft(createEmptyMilestoneForm());
  }, [contractLotByTender, expandedTenderDetail]);

  async function handlePermission(tenderId, approved) {
    try {
      await updateTenderOpenPermission(tenderId, { approved });
      setMessage(approved ? 'Opening permission recorded.' : 'Opening permission rejected.');
      await loadQueue();
    } catch (error) {
      setMessage(error.message || 'Unable to update opening permission.');
    }
  }

  async function handleOpenNextBid(tenderId, payload = {}) {
    try {
      const response = await openNextTenderBid(tenderId, payload);
      const count = response?.bids?.length || 1;
      setMessage(`Unlocked ${count === 1 ? response?.bid?.bid_reference || 'the next bid' : `${count} bids`} for evaluation.`);
      await loadQueue();
    } catch (error) {
      setMessage(error.message || 'Unable to unlock the next bid.');
    }
  }

  function toggleLot(tenderId, lotId) {
    const key = `${tenderId}-${lotId}`;
    setExpandedLots((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function lotIsExpanded(tenderId, lotId) {
    const key = `${tenderId}-${lotId}`;
    return expandedLots[key] ?? true;
  }

  function handleContractLotChange(detail, lotId) {
    setContractLotByTender((prev) => ({ ...prev, [detail.id]: String(lotId) }));
    setContractDraft(buildContractForm(detail, lotId));
    setMilestoneDraft(createEmptyMilestoneForm());
  }

  function renderBidTable(bids, { tenderLocked, downloadUnlocked }) {
    return (
      <div className="overflow-hidden rounded-[1.5rem] border border-slate-200">
        <table className="w-full min-w-[980px] text-left">
          <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">
            <tr>
              <th className="px-6 py-4">Bid</th>
              <th className="px-6 py-4">Submitted</th>
              <th className="px-6 py-4">Evaluation</th>
              <th className="px-6 py-4">Status</th>
              <th className="px-6 py-4">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {bids.length ? (
              bids.map((bid) => {
                const locked = tenderLocked || (!bid.is_open_for_evaluation && !bid.evaluation);
                const downloadDisabled = !downloadUnlocked || locked || !bid.documents?.length || downloadingArchive === `bid-${bid.id}`;
                return (
                  <tr key={bid.id}>
                    <td className="px-6 py-5">
                      <p className="font-black">{bid.bid_reference}</p>
                      <p className="mt-1 text-sm text-slate-500">{bid.company_name || bid.supplier_name}</p>
                    </td>
                    <td className="px-6 py-5 text-sm text-slate-500">{formatDate(bid.submitted_at)}</td>
                    <td className="px-6 py-5">
                      {bid.evaluation ? (
                        <div className="space-y-2">
                          <div className="flex flex-wrap gap-2">
                            <Pill tone="emerald">Total {bid.evaluation.total_score}</Pill>
                            <Pill tone="blue">{bid.evaluation.recommendation?.replace(/_/g, ' ')}</Pill>
                          </div>
                          <p className="text-xs uppercase tracking-[0.2em] text-slate-400">
                            C {bid.evaluation.compliance_score} · T {bid.evaluation.technical_score} · F {bid.evaluation.financial_score}
                          </p>
                        </div>
                      ) : (
                        <span className="text-sm text-slate-400">Awaiting evaluation</span>
                      )}
                    </td>
                    <td className="px-6 py-5">
                      {bid.evaluation ? (
                        <span className="rounded-full bg-emerald-100 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.25em] text-emerald-700">
                          {bid.status?.replace(/_/g, ' ')}
                        </span>
                      ) : locked ? (
                        <span className="inline-flex items-center gap-2 text-sm text-slate-500">
                          <LockKeyhole size={14} />
                          Locked
                        </span>
                      ) : (
                        <span className="rounded-full bg-blue-100 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.25em] text-blue-700">
                          Open for evaluation
                        </span>
                      )}
                    </td>
                    <td className="px-6 py-5">
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={downloadDisabled}
                          onClick={() => downloadArchive('bid', bid.id)}
                          className="inline-flex items-center gap-2 rounded-2xl border border-red-200 px-4 py-3 text-sm font-bold text-[#E30613] transition hover:border-[#E30613] hover:bg-red-50 disabled:opacity-50"
                        >
                          <Download size={16} />
                          {downloadingArchive === `bid-${bid.id}` ? 'ZIP' : 'Docs'}
                        </button>
                        <button
                          type="button"
                          disabled={locked && !bid.evaluation}
                          onClick={() => openEvaluation(bid)}
                          className="rounded-2xl bg-slate-900 px-4 py-3 text-sm font-bold text-white transition hover:bg-black disabled:opacity-50"
                        >
                          {bid.evaluation ? 'Review Scores' : 'Evaluate'}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan="5" className="px-6 py-16 text-center text-slate-400">
                  No bids are available for this tender.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    );
  }

  const canSubmitEvaluation = useMemo(() => {
    return Boolean(
      draft.compliance_score !== ''
      && draft.technical_score !== ''
      && draft.financial_score !== ''
      && draft.recommendation
      && draft.notes.trim()
      && draft.evaluated_file,
    );
  }, [draft]);

  async function handleSave() {
    if (!activeBid || activeBid.evaluation) {
      return;
    }

    if (!canSubmitEvaluation) {
      setMessage('Fill every evaluation field before submitting.');
      return;
    }

    try {
      setSavingEvaluation(true);
      const formData = new FormData();
      Object.entries(draft).forEach(([key, value]) => {
        if (value === null || value === undefined) {
          return;
        }
        formData.append(key, value);
      });
      await evaluateBid(activeBid.id, formData);
      setActiveBid(null);
      setDraft(createEmptyDraft());
      setMessage(`Evaluation saved for ${activeBid.bid_reference}.`);
      await loadQueue();
    } catch (error) {
      setMessage(error.message || 'Unable to save evaluation.');
    } finally {
      setSavingEvaluation(false);
    }
  }

  async function handleSaveContract(event, detail) {
    event.preventDefault();
    if (!detail || !expandedAward) {
      return;
    }

    try {
      setSavingContract(true);
      await upsertAward(detail.id, {
        ...contractDraft,
        lot: contractDraft.lot || expandedAward.lot,
        winning_bid: contractDraft.winning_bid || expandedAward.winning_bid,
      });
      setMessage('Award and contract updated.');
      await loadQueue();
    } catch (error) {
      setMessage(error.message || 'Unable to update award and contract.');
    } finally {
      setSavingContract(false);
    }
  }

  async function handleAddMilestone(event, detail) {
    event.preventDefault();
    if (!detail || !expandedAward) {
      return;
    }

    try {
      setSavingMilestone(true);
      await createMilestone(detail.id, {
        ...milestoneDraft,
        lot: expandedAward.lot || undefined,
      });
      setMilestoneDraft(createEmptyMilestoneForm());
      setMessage('Milestone added.');
      await loadQueue();
    } catch (error) {
      setMessage(error.message || 'Unable to add milestone.');
    } finally {
      setSavingMilestone(false);
    }
  }

  async function handleToggleMilestone(detail, milestone, nextValue) {
    try {
      await updateMilestone(detail.id, milestone.id, {
        title: milestone.title,
        due_date: milestone.due_date,
        notes: milestone.notes || '',
        is_completed: nextValue,
        lot: expandedAward?.lot || undefined,
      });
      setMessage(nextValue ? 'Milestone marked complete.' : 'Milestone reopened.');
      await loadQueue();
    } catch (error) {
      setMessage(error.message || 'Unable to update milestone.');
    }
  }

  async function handleStatusUpdate() {
    if (!activeBid?.evaluation) {
      return;
    }
    if (!statusDraft || statusDraft === activeBid.status) {
      setMessage('Choose a different status before updating it.');
      return;
    }

    try {
      setUpdatingStatus(true);
      const payload = await updateBidStatus(activeBid.id, { status: statusDraft });
      setActiveBid(payload?.bid || activeBid);
      setMessage(`Status updated for ${activeBid.bid_reference}.`);
      await loadQueue({ silent: true });
    } catch (error) {
      setMessage(error.message || 'Unable to update bid status.');
    } finally {
      setUpdatingStatus(false);
    }
  }

  function handleRepublishDecision(shouldRepublish) {
    if (!republishPromptTender) {
      setShowRepublishPrompt(false);
      return;
    }
    setShowRepublishPrompt(false);
    setHandledRepublishTenderId(String(republishPromptTender.id));
    if (shouldRepublish) {
      navigate(`/tenders/${republishPromptTender.id}`, { state: { openRepublishModal: true } });
    } else {
      setMessage('Tender locked as no awarded.');
    }
  }

  if (loading) {
    return <LoadingPanel label="Loading evaluation workbench" />;
  }

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
        <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-[#E30613]">Evaluation</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-950">Bid evaluation flow</h1>
      </section>

      {showRepublishPrompt && republishPromptTender ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-xl rounded-[2rem] bg-white p-6 shadow-2xl">
            <p className="text-[11px] font-bold uppercase tracking-[0.3em] text-red-600">Republish Decision</p>
            <h2 className="mt-2 text-2xl font-black tracking-tight">Do you want to republish this tender?</h2>
            <p className="mt-3 text-sm text-slate-500">
              {republishPromptTender.reference_number} has been locked as no awarded because all evaluated bids were rejected.
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => handleRepublishDecision(false)}
                className="rounded-2xl border border-slate-200 px-5 py-3 text-sm font-bold text-slate-600"
              >
                No, keep locked
              </button>
              <button
                type="button"
                onClick={() => handleRepublishDecision(true)}
                className="rounded-2xl bg-red-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-red-700"
              >
                Yes, republish
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <section className="flex flex-col gap-4 rounded-lg border border-slate-200 bg-white p-4 shadow-sm md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-3 text-slate-500">
          <Filter size={18} className="text-red-600" />
          <span className="text-sm font-medium">Filter by tender</span>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="relative min-w-[220px]">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white py-3 pl-11 pr-4 text-sm outline-none transition focus:border-[#E30613]"
              placeholder="Search by title or tender number"
            />
          </label>
          <select
            value={selectedTenderId}
            onChange={(event) => setSelectedTenderId(event.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm outline-none transition focus:border-[#E30613]"
          >
            <option value="all">All tenders</option>
            {tenders
              .filter((tender) => (tender.opening_at ? new Date(tender.opening_at).getTime() <= Date.now() : false))
              .map((tender) => (
                <option key={tender.id} value={tender.id}>
                  {tender.reference_number}
                </option>
              ))}
          </select>
          <input
            type="datetime-local"
            value={openingFrom}
            onChange={(event) => setOpeningFrom(event.target.value)}
            className={FORM_CONTROL_CLASS}
            aria-label="Opening from"
          />
          <input
            type="datetime-local"
            value={openingTo}
            onChange={(event) => setOpeningTo(event.target.value)}
            className={FORM_CONTROL_CLASS}
            aria-label="Opening to"
          />
          {livePollingEnabled ? (
            <span className="inline-flex items-center gap-2 rounded-full bg-emerald-50 px-3 py-2 text-[11px] font-bold uppercase tracking-[0.25em] text-emerald-700">
              <RefreshCw size={12} />
              Live updates on
            </span>
          ) : null}
        </div>
      </section>

      <PaginationBar
        page={page}
        totalPages={totalPages}
        totalItems={visibleTenders.length}
        itemLabel={`evaluation tender${visibleTenders.length === 1 ? '' : 's'}`}
        pageSize={pageSize}
        pageSizeOptions={[2, 4, 6, 8]}
        onPageSizeChange={setPageSize}
        onPrevious={() => setPage((prev) => Math.max(prev - 1, 1))}
        onNext={() => setPage((prev) => Math.min(prev + 1, totalPages))}
      />

      <div className="space-y-6">
        {!visibleTenders.length ? (
          <div className="rounded-[2rem] border border-dashed border-slate-200 bg-white px-6 py-16 text-center text-slate-400">
            No evaluation tenders match the current filters.
          </div>
        ) : null}

        {paginatedVisibleTenders.map((detail) => {
          const openingReached = detail.opening_at ? new Date(detail.opening_at).getTime() <= Date.now() : false;
          const openBid = (detail.bids || []).find((bid) => bid.is_open_for_evaluation && !bid.evaluation);
          const evaluatedCount = detail.evaluation_summary?.evaluated_bids || (detail.bids || []).filter((bid) => bid.evaluation).length;
          const lockedCount = (detail.bids || []).filter((bid) => !bid.is_open_for_evaluation && !bid.evaluation).length;
          const tenderLocked = ['awarded', 'no_awarded'].includes(detail.status);
          const awardSummaries = getTenderAwardRecords(detail);
          const awardSummary = awardSummaries[0] || null;
          const requiredOpeningPermissionMembers = getRequiredOpeningPermissionMembers(detail);
          const committeeComplete =
            requiredOpeningPermissionMembers.length === 0 ||
            requiredOpeningPermissionMembers.every((member) => member.opening_permission_status === 'granted');
          const pendingOpeningPermissionMembers = requiredOpeningPermissionMembers.filter(
            (member) => member.opening_permission_status !== 'granted',
          );
          const myCommitteeRecord = (detail.committee_members || []).find(
            (member) => member.email?.toLowerCase() === currentUser?.email?.toLowerCase(),
          );
          const myOpeningPermissionRequired = Boolean(
            myCommitteeRecord
            && hasCommitteeRolePermission(currentUser?.organization?.role_permissions, myCommitteeRecord.role, 'grant_opening_permission'),
          );
          const expanded = String(expandedTenderId) === String(detail.id);
          const liveTender = isTenderEvaluationLive(detail, currentUser?.organization?.role_permissions);
          const downloadUnlocked = isDownloadUnlocked(detail, committeeComplete);
          const allDocumentsUnlocked = downloadUnlocked && !(detail.bids || []).some((bid) => !bid.is_open_for_evaluation && !bid.evaluation);
          const lotsEnabled = Boolean(detail.lots_enabled || detail.use_lots);
          const lotGroups = lotsEnabled ? groupBidsByLot(detail) : [];
          const workflowStep = getEvaluationWorkflowStep({
            openingReached,
            committeeComplete,
            evaluatedCount,
            totalBids: (detail.bids || []).length,
            tenderLocked,
          });
          const nextAction = getNextEvaluationAction({
            openingReached,
            committeeComplete,
            evaluatedCount,
            totalBids: (detail.bids || []).length,
            pendingCount: lockedCount,
            tenderLocked,
          });

          if (adminWorkflowOnly) {
            return (
              <AdminEvaluationCard
                key={detail.id}
                detail={detail}
                workflowStep={workflowStep}
                nextAction={nextAction}
                lotGroups={lotGroups}
                lotsEnabled={lotsEnabled}
                openingReached={openingReached}
                committeeComplete={committeeComplete}
                tenderLocked={tenderLocked}
              />
            );
          }

          if (lotsEnabled) {
            return (
              <EvaluationWithLots
                key={detail.id}
                detail={detail}
                workflowStep={workflowStep}
                liveTender={liveTender}
                expanded={expanded}
                onToggle={() => setExpandedTenderId(expanded ? '' : String(detail.id))}
                openingReached={openingReached}
                committeeComplete={committeeComplete}
                tenderLocked={tenderLocked}
                downloadUnlocked={downloadUnlocked}
                downloadingArchive={downloadingArchive}
                evaluatedCount={evaluatedCount}
                lockedCount={lockedCount}
                lotGroups={lotGroups}
                lotIsExpanded={lotIsExpanded}
                onToggleLot={toggleLot}
                onOpenAllLots={() => handleOpenNextBid(detail.id, { all_lots: true })}
                onOpenLot={(tenderId, lotId) => handleOpenNextBid(tenderId, { lot: lotId })}
                onDownloadTender={() => downloadArchive('tender', detail.id)}
                onDownloadLot={(tenderId, lotId) => downloadArchive('lot', tenderId, lotId)}
                renderBidTable={renderBidTable}
              />
            );
          }

          return (
            <EvaluationWithoutLots
              key={detail.id}
              detail={detail}
              workflowStep={workflowStep}
              liveTender={liveTender}
              expanded={expanded}
              onToggle={() => setExpandedTenderId(expanded ? '' : String(detail.id))}
              openingReached={openingReached}
              committeeComplete={committeeComplete}
              tenderLocked={tenderLocked}
              downloadUnlocked={downloadUnlocked}
              allDocumentsUnlocked={allDocumentsUnlocked}
              downloadingArchive={downloadingArchive}
              evaluatedCount={evaluatedCount}
              lockedCount={lockedCount}
              openBid={openBid}
              myCommitteeRecord={myCommitteeRecord}
              myOpeningPermissionRequired={myOpeningPermissionRequired}
              onDownloadTender={() => downloadArchive('tender', detail.id)}
              onGrantPermission={() => handlePermission(detail.id, true)}
              onOpenNextBid={() => handleOpenNextBid(detail.id)}
              renderBidTable={renderBidTable}
            />
          );

          return (
            <section key={detail.id} className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
              <button
                type="button"
                onClick={() => setExpandedTenderId(expanded ? '' : String(detail.id))}
                className="flex w-full items-start justify-between gap-4 px-6 py-5 text-left transition hover:bg-slate-50"
              >
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">{detail.reference_number}</p>
                  <h2 className="mt-2 text-lg font-medium tracking-tight text-slate-950">{detail.title}</h2>
                  <p className="mt-2 text-sm text-slate-500">
                    Opens {formatDate(detail.opening_at)} · Evaluation window ends {detail.evaluation_deadline_at ? formatDate(detail.evaluation_deadline_at) : formatRelativeTime(detail.opening_at)}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  {liveTender ? (
                    <span className="rounded-full bg-emerald-50 px-3 py-2 text-[11px] font-bold uppercase tracking-[0.25em] text-emerald-700">
                      Live
                    </span>
                  ) : null}
                  {awardSummary ? (
                    <span className="rounded-full bg-emerald-50 px-3 py-2 text-[11px] font-bold uppercase tracking-[0.25em] text-emerald-700">
                      Awarded
                    </span>
                  ) : null}
                  {expanded ? <ChevronUp size={18} className="text-slate-400" /> : <ChevronDown size={18} className="text-slate-400" />}
                </div>
              </button>

              {expanded ? (
                <div className="border-t border-slate-200 px-6 py-6">
                  <WorkflowSteps activeStep={workflowStep} />

                  <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                    <div className="grid gap-4 md:grid-cols-4">
                      <Metric label="Bids" value={(detail.bids || []).length} />
                      <Metric label="Locked" value={lockedCount} />
                      <Metric label="Open Now" value={openBid?.bid_reference || 'None'} />
                      <Metric label="Evaluated" value={evaluatedCount} />
                    </div>
                  <div className="flex flex-wrap gap-3">
                      <button
                        type="button"
                        onClick={() => downloadArchive('tender', detail.id)}
                        disabled={!allDocumentsUnlocked || downloadingArchive === `tender-${detail.id}` || !(detail.bids || []).some((bid) => bid.documents?.length)}
                        className="inline-flex items-center gap-2 rounded-2xl bg-[#E30613] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#B30510] disabled:opacity-50"
                      >
                        <Download size={16} />
                        {downloadingArchive === `tender-${detail.id}` ? 'Preparing ZIP' : 'Download Tender ZIP'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handlePermission(detail.id, true)}
                        disabled={!openingReached || !myOpeningPermissionRequired || myCommitteeRecord?.opening_permission_status === 'granted'}
                        className="inline-flex items-center gap-2 rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold text-slate-700 transition hover:border-red-200 hover:text-red-600 disabled:opacity-50"
                      >
                        <Unlock size={16} />
                        {myCommitteeRecord?.opening_permission_status === 'granted'
                          ? 'Granted'
                          : myOpeningPermissionRequired
                            ? 'Grant Open Permission'
                            : 'No Permission Needed'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenNextBid(detail.id)}
                        disabled={!openingReached || !committeeComplete || tenderLocked || lotsEnabled}
                        className="inline-flex items-center gap-2 rounded-2xl bg-slate-900 px-4 py-3 text-sm font-bold text-white transition hover:bg-black disabled:opacity-50"
                      >
                        <Gavel size={16} />
                        {lotsEnabled ? 'Use Lot Unlocks' : tenderLocked ? 'Locked' : 'Open Next Bid'}
                      </button>
                      {lotsEnabled ? (
                        <button
                          type="button"
                          onClick={() => handleOpenNextBid(detail.id, { all_lots: true })}
                          disabled={!openingReached || !committeeComplete || tenderLocked}
                          className="inline-flex items-center gap-2 rounded-2xl bg-slate-900 px-4 py-3 text-sm font-bold text-white transition hover:bg-black disabled:opacity-50"
                        >
                          <Unlock size={16} />
                          Unlock All Lots
                        </button>
                      ) : null}
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap gap-2">
                    <StatusPill tone={committeeComplete ? 'dark' : 'red'}>
                      Approvals {requiredOpeningPermissionMembers.filter((member) => member.opening_permission_status === 'granted').length}/{requiredOpeningPermissionMembers.length}
                    </StatusPill>
                    <StatusPill tone={pendingOpeningPermissionMembers.length ? 'red' : 'gray'}>
                      Pending {pendingOpeningPermissionMembers.length}
                    </StatusPill>
                    <StatusPill tone={openingReached ? 'dark' : 'gray'}>
                      {openingReached ? 'Opening reached' : 'Tender locked'}
                    </StatusPill>
                  </div>

                  {!openingReached ? (
                    <div className="mt-6 rounded-[1.5rem] border border-amber-200 bg-amber-50 px-4 py-4 text-sm text-amber-900">
                      Nobody can open or evaluate bids until the opening time is reached.
                    </div>
                  ) : null}
                  {tenderLocked ? (
                    <div className="mt-4 rounded-[1.5rem] border border-emerald-200 bg-emerald-50 px-4 py-4 text-sm text-emerald-900">
                      This tender is locked. Evaluation is no longer live.
                    </div>
                  ) : null}

                  {awardSummaries.length ? (
                    <div className="mt-4 rounded-[1.5rem] border border-emerald-200 bg-emerald-50 px-5 py-5">
                      <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-emerald-700">Award & Contract</p>
                      <div className="mt-3 grid gap-3 lg:grid-cols-2">
                        {awardSummaries.map((award) => {
                          const milestones = award.milestones || [];
                          const completedMilestones = milestones.filter((milestone) => milestone.is_completed).length;
                          return (
                            <article key={award.id} className="rounded-2xl bg-white px-4 py-4">
                              <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                                <div>
                                  <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-emerald-700">
                                    {award.lot_number ? `Lot ${award.lot_number}` : 'Tender-wide'}
                                  </p>
                                  <p className="mt-2 text-sm font-black text-slate-900">{award.lot_title || award.tender_title}</p>
                                  <p className="mt-1 text-sm text-slate-500">{award.winning_company || 'No winner recorded'}</p>
                                </div>
                                <span className="rounded-full bg-emerald-100 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.2em] text-emerald-700">
                                  {award.contract_status?.replace(/_/g, ' ') || 'draft'}
                                </span>
                              </div>
                              <div className="mt-4 grid gap-3 md:grid-cols-3">
                                <div className="rounded-2xl bg-slate-50 px-4 py-3">
                                  <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Contract</p>
                                  <p className="mt-2 text-sm font-bold text-slate-900">{award.contract_reference || 'Not set'}</p>
                                </div>
                                <div className="rounded-2xl bg-slate-50 px-4 py-3">
                                  <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Progress</p>
                                  <p className="mt-2 text-sm font-bold text-slate-900">{award.contract_progress_percent || 0}%</p>
                                </div>
                                <div className="rounded-2xl bg-slate-50 px-4 py-3">
                                  <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Milestones</p>
                                  <p className="mt-2 text-sm font-bold text-slate-900">{completedMilestones}/{milestones.length}</p>
                                </div>
                              </div>
                              {milestones.length ? (
                                <div className="mt-4 space-y-2">
                                  {milestones.map((milestone) => (
                                    <div key={milestone.id} className="flex flex-col gap-2 rounded-2xl border border-slate-200 px-4 py-3 md:flex-row md:items-center md:justify-between">
                                      <div>
                                        <p className="text-sm font-bold text-slate-900">{milestone.title}</p>
                                        <p className="mt-1 text-xs text-slate-500">Due {milestone.due_date || 'Not scheduled'}</p>
                                      </div>
                                      <span className={`rounded-full px-3 py-1 text-[11px] font-bold uppercase tracking-[0.2em] ${milestone.is_completed ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                                        {milestone.is_completed ? 'Completed' : 'Open'}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <p className="mt-4 rounded-2xl border border-dashed border-slate-200 px-4 py-3 text-sm text-slate-400">
                                  No milestones recorded for this award.
                                </p>
                              )}
                            </article>
                          );
                        })}
                      </div>
                      <div className="mt-4 flex flex-wrap gap-2">
                        <span className="rounded-full bg-white px-3 py-2 text-[11px] font-bold uppercase tracking-[0.25em] text-emerald-700">Draft</span>
                        <span className="rounded-full bg-white px-3 py-2 text-[11px] font-bold uppercase tracking-[0.25em] text-emerald-700">Active</span>
                        <span className="rounded-full bg-white px-3 py-2 text-[11px] font-bold uppercase tracking-[0.25em] text-emerald-700">In Progress</span>
                        <span className="rounded-full bg-white px-3 py-2 text-[11px] font-bold uppercase tracking-[0.25em] text-emerald-700">Completed</span>
                      </div>
                    </div>
                  ) : null}

                  {expandedTenderDetail && awardSummary && canManageAwardWorkflow ? (
                    <div className="mt-5 grid gap-5 lg:grid-cols-[1.05fr_0.95fr]">
                      <form
                        onSubmit={(event) => handleSaveContract(event, expandedTenderDetail)}
                        className="rounded-[1.5rem] border border-slate-200 bg-slate-50 p-5"
                      >
                        <div className="flex items-center justify-between gap-4">
                          <div>
                            <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Award form</p>
                            <h3 className="mt-1 text-lg font-black tracking-tight">Update contract details</h3>
                          </div>
                        </div>
                        <div className="mt-4 space-y-4">
                          {tenderUsesLots(expandedTenderDetail) ? (
                            <label className="block">
                              <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Lot contract</span>
                              <select
                                value={selectedContractLot}
                                onChange={(event) => handleContractLotChange(expandedTenderDetail, event.target.value)}
                                className={FORM_CONTROL_CLASS}
                              >
                                {expandedAwards.map((award) => (
                                  <option key={award.id} value={award.lot || ''}>
                                    {award.lot_number ? `${award.lot_number} - ${award.lot_title || award.tender_title}` : 'Tender-wide award'}
                                  </option>
                                ))}
                              </select>
                            </label>
                          ) : null}
                          <label className="block">
                            <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Winning Bid</span>
                            <input value={expandedAward?.winning_bid_reference || contractDraft.winning_bid} disabled className={FORM_CONTROL_CLASS} />
                          </label>
                          <label className="block">
                            <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Contract Reference</span>
                            <input
                              value={contractDraft.contract_reference}
                              onChange={(event) => setContractDraft((prev) => ({ ...prev, contract_reference: event.target.value }))}
                              className={FORM_CONTROL_CLASS}
                            />
                          </label>
                          <div className="grid gap-4 md:grid-cols-2">
                            <label className="block">
                              <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Contract Status</span>
                              <select
                                value={contractDraft.contract_status}
                                onChange={(event) => setContractDraft((prev) => ({ ...prev, contract_status: event.target.value }))}
                                className={FORM_CONTROL_CLASS}
                              >
                                {CONTRACT_STATUS_OPTIONS.map((option) => (
                                  <option key={option.value} value={option.value}>
                                    {option.label}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label className="block">
                              <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Progress Percent</span>
                              <input
                                type="number"
                                min="0"
                                max="100"
                                value={contractDraft.contract_progress_percent}
                                onChange={(event) => setContractDraft((prev) => ({ ...prev, contract_progress_percent: Number(event.target.value) }))}
                                className={FORM_CONTROL_CLASS}
                              />
                            </label>
                          </div>
                          <label className="block">
                            <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Decision Notes</span>
                            <textarea
                              rows="4"
                              value={contractDraft.decision_notes}
                              onChange={(event) => setContractDraft((prev) => ({ ...prev, decision_notes: event.target.value }))}
                              className={FORM_TEXTAREA_CLASS}
                            />
                          </label>
                          <button
                            type="submit"
                            disabled={savingContract}
                            className="rounded-2xl bg-slate-900 px-5 py-3 text-sm font-bold text-white transition hover:bg-black disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {savingContract ? 'Saving...' : 'Save Award'}
                          </button>
                        </div>
                      </form>

                      <form
                        onSubmit={(event) => handleAddMilestone(event, expandedTenderDetail)}
                        className="rounded-[1.5rem] border border-slate-200 bg-slate-50 p-5"
                      >
                        <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Milestones</p>
                        <h3 className="mt-1 text-lg font-black tracking-tight">Add or update milestone</h3>
                        <div className="mt-4 space-y-4">
                          <label className="block">
                            <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Title</span>
                            <input
                              value={milestoneDraft.title}
                              onChange={(event) => setMilestoneDraft((prev) => ({ ...prev, title: event.target.value }))}
                              className={FORM_CONTROL_CLASS}
                            />
                          </label>
                          <label className="block">
                            <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Due Date</span>
                            <input
                              type="date"
                              value={milestoneDraft.due_date}
                              onChange={(event) => setMilestoneDraft((prev) => ({ ...prev, due_date: event.target.value }))}
                              className={FORM_CONTROL_CLASS}
                            />
                          </label>
                          <label className="block">
                            <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Notes</span>
                            <textarea
                              rows="4"
                              value={milestoneDraft.notes}
                              onChange={(event) => setMilestoneDraft((prev) => ({ ...prev, notes: event.target.value }))}
                              className={FORM_TEXTAREA_CLASS}
                            />
                          </label>
                          <label className="inline-flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3">
                            <input
                              type="checkbox"
                              checked={milestoneDraft.is_completed}
                              onChange={(event) => setMilestoneDraft((prev) => ({ ...prev, is_completed: event.target.checked }))}
                            />
                            <span className="text-sm font-medium text-slate-700">Mark milestone as completed</span>
                          </label>
                          <button
                            type="submit"
                            disabled={savingMilestone}
                            className="rounded-2xl border border-slate-200 px-5 py-3 text-sm font-bold text-slate-700 transition hover:border-red-200 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {savingMilestone ? 'Saving...' : 'Add Milestone'}
                          </button>
                        </div>
                      </form>
                    </div>
                  ) : null}

                  {expandedTenderDetail && awardSummary && expandedAward?.milestones?.length ? (
                    <div className="mt-5 space-y-3">
                      <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Existing milestones</p>
                      {expandedAward.milestones.map((milestone) => (
                        <div key={milestone.id} className="rounded-[1.5rem] border border-slate-200 p-4">
                          <div className="flex items-center justify-between gap-4">
                            <div>
                              <p className="font-bold text-slate-900">{milestone.title}</p>
                              <p className="mt-1 text-sm text-slate-500">Due {milestone.due_date || 'Not scheduled'}</p>
                            </div>
                            <span className={`rounded-full px-3 py-1 text-[11px] font-bold uppercase tracking-[0.25em] ${milestone.is_completed ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                              {milestone.is_completed ? 'Completed' : 'Open'}
                            </span>
                          </div>
                          <p className="mt-3 text-sm text-slate-600">{milestone.notes || 'No notes recorded.'}</p>
                          {canManageAwardWorkflow ? (
                            <label className="mt-4 inline-flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3">
                              <input
                                type="checkbox"
                                checked={Boolean(milestone.is_completed)}
                                onChange={(event) => handleToggleMilestone(expandedTenderDetail, milestone, event.target.checked)}
                              />
                              <span className="text-sm font-medium text-slate-700">Mark as completed</span>
                            </label>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  ) : null}

                  {lotsEnabled ? (
                    <div className="mt-6 space-y-4">
                      {lotGroups.length ? (
                        lotGroups.map(({ lot, bids }) => {
                          const lotExpanded = lotIsExpanded(detail.id, lot.id);
                          const lotArchiveKey = `lot-${detail.id}-${lot.id}`;
                          const lotTerminal = ['awarded', 'closed', 'cancelled'].includes(lot.status);
                          const lotPendingLocked = bids.some((bid) => !bid.is_open_for_evaluation && !bid.evaluation);
                          const lotDownloadDisabled = !downloadUnlocked || lotPendingLocked || !bids.some((bid) => bid.documents?.length) || downloadingArchive === lotArchiveKey;
                          const lotEvaluatedCount = bids.filter((bid) => bid.evaluation).length;
                          return (
                            <div key={lot.id} className="overflow-hidden rounded-[1.5rem] border border-slate-200 bg-white">
                              <button
                                type="button"
                                onClick={() => toggleLot(detail.id, lot.id)}
                                className="flex w-full flex-col gap-3 bg-slate-50 px-5 py-4 text-left transition hover:bg-slate-100 md:flex-row md:items-center md:justify-between"
                              >
                                <div>
                                  <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-[#E30613]">{lot.lot_number}</p>
                                  <h3 className="mt-1 text-lg font-black text-slate-950">{lot.title}</h3>
                                  <p className="mt-1 text-sm text-slate-500">
                                    {bids.length} submitted bid{bids.length === 1 ? '' : 's'} · {lotEvaluatedCount} evaluated
                                  </p>
                                </div>
                                <div className="flex items-center gap-3">
                                  <span className="rounded-full bg-white px-3 py-2 text-[11px] font-bold uppercase tracking-[0.2em] text-slate-600 ring-1 ring-slate-200">
                                    {lotTerminal ? lot.status?.replace(/_/g, ' ') : lotPendingLocked ? 'Locked' : 'Unlocked'}
                                  </span>
                                  {lotExpanded ? <ChevronUp size={18} className="text-slate-400" /> : <ChevronDown size={18} className="text-slate-400" />}
                                </div>
                              </button>
                              {lotExpanded ? (
                                <div className="space-y-4 p-4">
                                  <div className="flex flex-wrap gap-3">
                                    <button
                                      type="button"
                                      onClick={() => handleOpenNextBid(detail.id, { lot: lot.id })}
                                      disabled={!openingReached || !committeeComplete || tenderLocked || lotTerminal || !lotPendingLocked || !bids.length}
                                      className="inline-flex items-center gap-2 rounded-2xl bg-slate-900 px-4 py-3 text-sm font-bold text-white transition hover:bg-black disabled:opacity-50"
                                    >
                                      <Unlock size={16} />
                                      {lotTerminal ? 'Lot Locked' : lotPendingLocked ? 'Unlock This Lot' : 'Lot Unlocked'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => downloadArchive('lot', detail.id, lot.id)}
                                      disabled={lotDownloadDisabled}
                                      className="inline-flex items-center gap-2 rounded-2xl bg-[#E30613] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#B30510] disabled:opacity-50"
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
                        })
                      ) : (
                        <div className="rounded-[1.5rem] border border-dashed border-slate-200 px-6 py-12 text-center text-slate-400">
                          No lots are configured for this tender.
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="mt-6">
                      {renderBidTable(detail.bids || [], { tenderLocked, downloadUnlocked })}
                    </div>
                  )}
                </div>
              ) : null}
            </section>
          );
        })}
      </div>

      {activeBid ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-3xl rounded-[2rem] bg-white p-6 shadow-2xl">
            <div className="mb-6 flex items-start justify-between gap-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.3em] text-red-600">Evaluate Bid</p>
                <h3 className="mt-2 text-2xl font-black tracking-tight">{activeBid.bid_reference}</h3>
                <p className="mt-1 text-sm text-slate-500">{activeBid.company_name || activeBid.supplier_name}</p>
              </div>
              <button
                type="button"
                onClick={() => setActiveBid(null)}
                className="rounded-2xl border border-slate-200 px-4 py-2 text-sm font-bold text-slate-500"
              >
                Close
              </button>
            </div>

            {activeBid.evaluation ? (
              <div className="space-y-5">
                <div className="grid gap-4 md:grid-cols-2">
                  <ScoreCard label="Compliance Score" value={activeBid.evaluation.compliance_score} />
                  <ScoreCard label="Technical Score" value={activeBid.evaluation.technical_score} />
                  <ScoreCard label="Financial Score" value={activeBid.evaluation.financial_score} />
                  <ScoreCard label="Total Score" value={activeBid.evaluation.total_score} />
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  <InfoCard label="Recommendation" value={activeBid.evaluation.recommendation?.replace(/_/g, ' ')} />
                  <InfoCard label="Evaluated By" value={activeBid.evaluation.evaluated_by_name} />
                </div>

                <InfoCard label="Notes" value={activeBid.evaluation.notes || 'No notes provided.'} />

                <div className="rounded-[1.5rem] border border-slate-200 bg-slate-50 px-4 py-4">
                  <div className="flex items-center gap-2 text-sm font-bold text-slate-700">
                    <ShieldCheck size={16} className="text-red-600" />
                    Bid status
                  </div>
                  <div className="mt-3 grid gap-3 md:grid-cols-[1fr_auto] md:items-end">
                    <label>
                      <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Current status</span>
                      <select
                        value={statusDraft}
                        onChange={(event) => setStatusDraft(event.target.value)}
                        disabled={!canUpdateBidStatus || activeTenderLocked}
                        className={FORM_CONTROL_CLASS}
                      >
                        {BID_STATUS_OPTIONS.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      type="button"
                      onClick={handleStatusUpdate}
                      disabled={!canUpdateBidStatus || activeTenderLocked || updatingStatus || statusDraft === activeBid.status}
                      className="rounded-2xl bg-slate-900 px-5 py-3 text-sm font-bold text-white transition hover:bg-black disabled:opacity-50"
                    >
                      {updatingStatus ? 'Updating...' : 'Update Status'}
                    </button>
                  </div>
                  {!canUpdateBidStatus ? (
                    <p className="mt-3 text-sm text-slate-500">You can view the scores, but this bid status is read-only for your role.</p>
                  ) : activeTenderLocked ? (
                    <p className="mt-3 text-sm text-slate-500">This tender is locked, so bid status changes are unavailable.</p>
                  ) : null}
                </div>
              </div>
            ) : (
              <>
                <div className="mb-5 rounded-[1.5rem] border border-amber-200 bg-amber-50 px-4 py-4 text-sm text-amber-900">
                  All evaluation fields are required before submission.
                </div>

                <div className="grid gap-5 md:grid-cols-2">
                  <ScoreField label="Compliance Score" value={draft.compliance_score} onChange={(value) => setDraft((prev) => ({ ...prev, compliance_score: value }))} />
                  <ScoreField label="Technical Score" value={draft.technical_score} onChange={(value) => setDraft((prev) => ({ ...prev, technical_score: value }))} />
                  <ScoreField label="Financial Score" value={draft.financial_score} onChange={(value) => setDraft((prev) => ({ ...prev, financial_score: value }))} />
                  <label>
                    <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Recommendation</span>
                    <select
                      value={draft.recommendation}
                      onChange={(event) => setDraft((prev) => ({ ...prev, recommendation: event.target.value }))}
                      required
                      className={FORM_CONTROL_CLASS}
                    >
                      <option value="">Select recommendation</option>
                      {BID_STATUS_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <label className="mt-5 block">
                  <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Evaluated File</span>
                  <input
                    type="file"
                    accept=".xls,.xlsx,.csv,.pdf"
                    required
                    onChange={(event) => setDraft((prev) => ({ ...prev, evaluated_file: event.target.files?.[0] || null }))}
                    className={FORM_CONTROL_CLASS}
                  />
                </label>

                <label className="mt-5 block">
                  <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Notes</span>
                  <textarea
                    rows="5"
                    required
                    value={draft.notes}
                    onChange={(event) => setDraft((prev) => ({ ...prev, notes: event.target.value }))}
                    className={FORM_TEXTAREA_CLASS}
                  />
                </label>

                <div className="mt-6 flex justify-end gap-3">
                  <button type="button" onClick={() => setActiveBid(null)} className="rounded-2xl border border-slate-200 px-5 py-3 text-sm font-bold text-slate-600">
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleSave}
                    disabled={!canSubmitEvaluation || savingEvaluation}
                    className="rounded-2xl bg-red-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-red-700 disabled:opacity-50"
                  >
                    {savingEvaluation ? 'Submitting...' : 'Submit Evaluation'}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Metric({ label, value }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
      <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-slate-500">{label}</p>
      <p className="mt-2 text-lg font-semibold tracking-tight text-slate-900">{value}</p>
    </div>
  );
}

function WorkflowSteps({ activeStep }) {
  const steps = ['Tender locked', 'Open for evaluation', 'Evaluate bids', 'Complete'];
  return (
    <div className="mb-5 grid gap-3 md:grid-cols-4">
      {steps.map((step, index) => {
        const number = index + 1;
        const active = number <= activeStep;
        return (
          <div
            key={step}
            className={`rounded-lg border px-4 py-3 transition ${
              active ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-600'
            }`}
          >
            <p className={`text-[10px] font-medium uppercase tracking-[0.16em] ${active ? 'text-red-200' : 'text-slate-500'}`}>
              Step {number}
            </p>
            <p className="mt-1 text-sm font-medium">{step}</p>
          </div>
        );
      })}
    </div>
  );
}

function AdminEvaluationCard({
  detail,
  workflowStep,
  nextAction,
  lotGroups,
  lotsEnabled,
  openingReached,
  committeeComplete,
  tenderLocked,
}) {
  const bids = detail.bids || [];
  const evaluatedCount = bids.filter((bid) => bid.evaluation).length;
  const pendingCount = bids.filter((bid) => !bid.is_open_for_evaluation && !bid.evaluation).length;

  return (
    <section className="self-start rounded-lg border border-slate-200 bg-white p-5 shadow-sm transition hover:border-[#E30613]">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0">
          <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-slate-500">{detail.reference_number}</p>
          <h2 className="mt-1 truncate text-lg font-medium tracking-tight text-slate-950">{detail.title}</h2>
        </div>
        <StatusPill tone={nextAction.includes('Pending') ? 'red' : nextAction === 'Complete' ? 'dark' : 'gray'}>
          {nextAction}
        </StatusPill>
      </div>

      <div className="mt-5">
        <WorkflowSteps activeStep={workflowStep} />
      </div>

      <div className="grid items-start gap-3 sm:grid-cols-3">
        <Metric label="Bids" value={bids.length} />
        <Metric label="Pending" value={pendingCount} />
        <Metric label="Evaluated" value={evaluatedCount} />
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        <StatusPill tone={openingReached ? 'dark' : 'red'}>{openingReached ? 'Opening reached' : 'Pending opening'}</StatusPill>
        <StatusPill tone={committeeComplete ? 'dark' : 'red'}>{committeeComplete ? 'Approved' : 'Pending approval'}</StatusPill>
        <StatusPill tone={tenderLocked ? 'dark' : 'gray'}>{tenderLocked ? 'Locked' : 'In workflow'}</StatusPill>
      </div>

      {lotsEnabled ? (
        <div className="mt-5 grid items-start gap-3 md:grid-cols-2 xl:grid-cols-3">
          {lotGroups.map(({ lot, bids: lotBids }) => {
            const lotEvaluated = lotBids.filter((bid) => bid.evaluation).length;
            const lotPending = lotBids.filter((bid) => !bid.is_open_for_evaluation && !bid.evaluation).length;
            const lotNext = getNextEvaluationAction({
              openingReached,
              committeeComplete,
              evaluatedCount: lotEvaluated,
              totalBids: lotBids.length,
              pendingCount: lotPending,
              tenderLocked: ['awarded', 'cancelled'].includes(lot.status) || tenderLocked,
            });
            return (
              <article key={lot.id} className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[10px] font-medium uppercase tracking-[0.16em] text-slate-500">Lot {lot.lot_number}</p>
                    <p className="mt-1 truncate text-sm font-medium text-slate-950">{lot.title}</p>
                  </div>
                  <StatusPill tone={lotNext.includes('Pending') ? 'red' : lotNext === 'Complete' ? 'dark' : 'gray'}>
                    {lotNext}
                  </StatusPill>
                </div>
                <div className="mt-4 grid grid-cols-3 gap-2">
                  <MiniMetric label="Bids" value={lotBids.length} />
                  <MiniMetric label="Pending" value={lotPending} />
                  <MiniMetric label="Done" value={lotEvaluated} />
                </div>
              </article>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}

function MiniMetric({ label, value }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-center">
      <p className="text-[10px] font-medium uppercase tracking-[0.14em] text-slate-500">{label}</p>
      <p className="mt-1 text-sm font-semibold text-slate-950">{value}</p>
    </div>
  );
}

function StatusPill({ tone = 'gray', children }) {
  const classes = tone === 'red'
    ? 'border-red-200 bg-red-50 text-[#E30613]'
    : tone === 'dark'
      ? 'border-slate-900 bg-slate-900 text-white'
      : 'border-slate-200 bg-slate-50 text-slate-700';
  return <span className={`rounded-full border px-3 py-1 text-[11px] font-medium uppercase tracking-[0.16em] ${classes}`}>{children}</span>;
}

function ScoreField({ label, value, onChange }) {
  return (
    <label>
      <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">{label}</span>
      <input
        type="number"
        min="0"
        max="100"
        required
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={FORM_CONTROL_CLASS}
      />
    </label>
  );
}

function ScoreCard({ label, value }) {
  return (
    <div className="rounded-[1.5rem] bg-slate-50 px-4 py-4">
      <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">{label}</p>
      <p className="mt-2 text-3xl font-black tracking-tight text-slate-900">{value}</p>
    </div>
  );
}

function InfoCard({ label, value }) {
  return (
    <div className="rounded-[1.5rem] bg-slate-50 px-4 py-4">
      <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">{label}</p>
      <p className="mt-2 text-sm font-medium text-slate-700">{value || 'Not available'}</p>
    </div>
  );
}

function Pill({ tone, children }) {
  const toneClass =
    tone === 'emerald'
      ? 'bg-emerald-100 text-emerald-700'
      : tone === 'blue'
        ? 'bg-blue-100 text-blue-700'
        : 'bg-slate-100 text-slate-600';
  return <span className={`rounded-full px-3 py-1 text-[11px] font-bold uppercase tracking-[0.25em] ${toneClass}`}>{children}</span>;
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
