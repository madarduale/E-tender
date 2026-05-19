import { useEffect, useMemo, useState } from 'react';
import { ClipboardList, FileText, Gavel, MessageSquare, Pencil, RefreshCw, ShieldCheck, Sparkles, Trash2, Trophy, UserPlus } from 'lucide-react';
import { Link, useLocation, useParams } from 'react-router-dom';
import {
  answerClarification,
  createAiInsight,
  createClarification,
  createEvaluationCriterion,
  createMilestone,
  createTenderLot,
  evaluateBid,
  fetchAiInsights,
  fetchAuditLogs,
  fetchClarifications,
  fetchEvaluationCriteria,
  fetchMilestones,
  fetchTenderStatistics,
  generateAiInsights,
  patchTender,
  republishTender,
  updateMilestone,
  upsertAward,
} from '../api';
import CountryCodeSelect from '../components/CountryCodeSelect';
import { getCountryName } from '../data/countries';
import { hasCommitteeRolePermission, hasUserPermission } from '../permissions';
import { FORM_CONTROL_CLASS, FORM_TEXTAREA_CLASS } from '../ui';
import { formatDate, formatRelativeTime, formatTenderLocationLabel, formatTenderScopeLabel, getDefaultTimezoneForCountry } from '../utils';

const TABS = [
  { id: 'overview', label: 'Overview', icon: ClipboardList },
  { id: 'documents', label: 'Documents', icon: FileText },
  { id: 'lots', label: 'Lots', icon: ClipboardList },
  { id: 'bids', label: 'Bids', icon: ShieldCheck },
  { id: 'evaluation', label: 'Evaluation', icon: Gavel },
  { id: 'contract', label: 'Award & Contract', icon: Trophy },
  { id: 'clarifications', label: 'Clarifications', icon: MessageSquare },
  { id: 'insights', label: 'AI Insights', icon: Sparkles },
  { id: 'audit', label: 'Audit', icon: ClipboardList },
];

const STATUS_OPTIONS = [
  { value: 'draft', label: 'Draft' },
  { value: 'pending_approval', label: 'Pending approval' },
  { value: 'active', label: 'Active' },
  { value: 'closed', label: 'Closed' },
  { value: 'evaluation', label: 'Evaluation' },
  { value: 'awarded', label: 'Awarded' },
  { value: 'no_awarded', label: 'No awarded' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'expired', label: 'Expired' },
];

const CONTRACT_STATUS_OPTIONS = [
  { value: 'draft', label: 'Draft' },
  { value: 'active', label: 'Active' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'completed', label: 'Completed' },
  { value: 'on_hold', label: 'On hold' },
];

const APPLICATION_LEVEL_OPTIONS = ['international', 'country', 'state', 'city'];

function createEmptyCommitteeMember() {
  return { name: '', email: '' };
}

function createEmptyLotForm() {
  return {
    lot_number: '',
    title: '',
    description: '',
    estimated_value: '',
    status: 'open',
  };
}

function createEmptyClarificationForm() {
  return {
    question: '',
    is_public: true,
  };
}

function createEmptyInsightForm() {
  return {
    insight_type: 'comparison',
    severity: 'medium',
    message: '',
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

function createEmptyCriterionForm(criteria = []) {
  return {
    name: '',
    weight: '',
    max_score: 100,
    display_order: (criteria?.length || 0) + 1,
  };
}

function toDateTimeLocal(value) {
  return value ? new Date(value).toISOString().slice(0, 16) : '';
}

function tenderUsesLots(detail) {
  return Boolean(detail?.lots_enabled || detail?.use_lots || detail?.lots?.length);
}

function awardLotStorageKey(tenderId) {
  return `etender:selected-award-lot:${tenderId}`;
}

function getStoredAwardLot(tenderId, detail) {
  if (!tenderUsesLots(detail) || typeof window === 'undefined') {
    return '';
  }
  const lotIds = new Set((detail?.lots || []).map((lot) => String(lot.id)));
  try {
    const storedLot = window.localStorage.getItem(awardLotStorageKey(tenderId));
    return storedLot && lotIds.has(String(storedLot)) ? String(storedLot) : '';
  } catch {
    return '';
  }
}

function storeAwardLot(tenderId, lotId) {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    if (lotId) {
      window.localStorage.setItem(awardLotStorageKey(tenderId), String(lotId));
    } else {
      window.localStorage.removeItem(awardLotStorageKey(tenderId));
    }
  } catch {
    // Ignore storage failures; the form still works for the current session.
  }
}

function buildEditForm(detail) {
  return {
    title: detail?.title || '',
    reference_number: detail?.reference_number || '',
    sponsoring_department: detail?.sponsoring_department || '',
    use_lots: tenderUsesLots(detail),
    country_code: detail?.country_code || 'SO',
    currency_code: detail?.currency_code || 'USD',
    timezone_name: detail?.timezone_name || 'Africa/Mogadishu',
    category: detail?.category || '',
    description: detail?.description || '',
    closing_at: toDateTimeLocal(detail?.closing_at),
    opening_at: toDateTimeLocal(detail?.opening_at),
    auto_notify_committee: detail?.auto_notify_committee ?? true,
    is_international: Boolean(detail?.is_international),
    status: detail?.status || 'draft',
  };
}

function buildAwardForm(detail, preferredLot = '') {
  const lotsEnabled = tenderUsesLots(detail);
  const awards = detail?.awards || [];
  const lots = detail?.lots || [];
  const selectedLot = lotsEnabled ? String(preferredLot || awards[0]?.lot || lots[0]?.id || '') : '';
  const matchingAward = lotsEnabled
    ? awards.find((award) => String(award.lot) === selectedLot) || null
    : detail?.award || awards.find((award) => !award.lot) || null;
  const availableBids = (detail?.bids || []).filter((bid) => !lotsEnabled || String(bid.lot_id) === selectedLot);

  return {
    lot: selectedLot,
    winning_bid: String(matchingAward?.winning_bid || availableBids[0]?.id || ''),
    decision_notes: matchingAward?.decision_notes || '',
    contract_reference: matchingAward?.contract_reference || '',
    contract_status: matchingAward?.contract_status || 'draft',
    contract_progress_percent: matchingAward?.contract_progress_percent ?? 0,
  };
}

function buildRepublishForm(detail) {
  return {
    mode: 'time',
    closing_at: detail?.closing_at ? new Date(detail.closing_at).toISOString().slice(0, 16) : '',
    opening_at: detail?.opening_at ? new Date(detail.opening_at).toISOString().slice(0, 16) : '',
    reason: '',
    country_code: detail?.country_code || 'SO',
    is_international: Boolean(detail?.is_international),
    scope_type: detail?.scope_type || 'country',
    application_levels: detail?.application_levels?.length ? detail.application_levels : ['country'],
    scope_states_text: (detail?.scope_states || []).join(', '),
    scope_cities_text: (detail?.scope_cities || []).join(', '),
  };
}

function canRepublishTenderFor(detail, user) {
  const isCreatedByCurrentUser = detail?.created_by === user?.id;
  const adminOwnsThisTender = user?.role !== 'admin' || isCreatedByCurrentUser;
  const canManageTender = adminOwnsThisTender && ['super_admin', 'admin', 'source_leader', 'procurement_officer'].includes(user?.role);
  return canManageTender && detail?.status === 'no_awarded' && !(detail?.awards || []).length;
}

export default function TenderDetailPage({ currentUser }) {
  const { tenderId } = useParams();
  const location = useLocation();
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [detail, setDetail] = useState(null);
  const [criteria, setCriteria] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [clarifications, setClarifications] = useState([]);
  const [aiInsights, setAiInsights] = useState([]);
  const [milestones, setMilestones] = useState([]);
  const [activeTab, setActiveTab] = useState('overview');
  const [activeBid, setActiveBid] = useState(null);
  const [showEditModal, setShowEditModal] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editForm, setEditForm] = useState(buildEditForm(null));
  const [committeeMembers, setCommitteeMembers] = useState([createEmptyCommitteeMember()]);
  const [lotForm, setLotForm] = useState(createEmptyLotForm());
  const [clarificationForm, setClarificationForm] = useState(createEmptyClarificationForm());
  const [insightForm, setInsightForm] = useState(createEmptyInsightForm());
  const [awardForm, setAwardForm] = useState(buildAwardForm(null));
  const [milestoneForm, setMilestoneForm] = useState(createEmptyMilestoneForm());
  const [criterionForm, setCriterionForm] = useState(createEmptyCriterionForm());
  const [showRepublishModal, setShowRepublishModal] = useState(false);
  const [savingRepublish, setSavingRepublish] = useState(false);
  const [republishForm, setRepublishForm] = useState(buildRepublishForm(null));
  const [showRepublishPrompt, setShowRepublishPrompt] = useState(false);
  const [promptHandledTenderId, setPromptHandledTenderId] = useState('');
  const [answerDrafts, setAnswerDrafts] = useState({});
  const [draft, setDraft] = useState({
    compliance_score: 0,
    technical_score: 0,
    financial_score: 0,
    recommendation: 'under_review',
    notes: '',
    evaluated_file: null,
  });

  const isCreatedByCurrentUser = detail?.created_by === currentUser?.id;
  const adminOwnsThisTender = currentUser?.role !== 'admin' || isCreatedByCurrentUser;
  const canManageTender = adminOwnsThisTender && ['super_admin', 'admin', 'source_leader', 'procurement_officer'].includes(currentUser?.role);
  const canRepublishTender = canRepublishTenderFor(detail, currentUser);
  const canEditTender = adminOwnsThisTender && (
    hasUserPermission(currentUser, 'edit_tenders') || (detail?.status === 'draft' && isCreatedByCurrentUser)
  );
  const myCommitteeRecord = (detail?.committee_members || []).find(
    (member) => member.email?.toLowerCase() === currentUser?.email?.toLowerCase(),
  );
  const canAnswerClarifications = Boolean(detail) && (
    isCreatedByCurrentUser
    || (adminOwnsThisTender && hasUserPermission(currentUser, 'manage_clarifications', hasUserPermission(currentUser, 'manage_tenders')))
    || hasCommitteeRolePermission(currentUser?.organization?.role_permissions, myCommitteeRecord?.role, 'answer_clarifications')
  );

  async function loadDetail() {
    setLoading(true);
    setMessage('');

    try {
      const [detailPayload, criteriaPayload, auditPayload, clarificationPayload, insightPayload, milestonePayload] = await Promise.all([
        fetchTenderStatistics(tenderId),
        fetchEvaluationCriteria(tenderId),
        fetchAuditLogs({ object_id: tenderId, page_size: 50 }),
        fetchClarifications(tenderId),
        fetchAiInsights(tenderId),
        fetchMilestones(tenderId),
      ]);

      setDetail(detailPayload);
      setCriteria(criteriaPayload || []);
      setAuditLogs(auditPayload?.results || []);
      setClarifications(clarificationPayload || []);
      setAiInsights(insightPayload || []);
      setMilestones(milestonePayload || []);
      setAwardForm(buildAwardForm(detailPayload, getStoredAwardLot(tenderId, detailPayload)));
      setCriterionForm(createEmptyCriterionForm(criteriaPayload || []));
      setRepublishForm(buildRepublishForm(detailPayload));
      if (location.state?.openRepublishModal && canRepublishTenderFor(detailPayload, currentUser)) {
        setRepublishForm(buildRepublishForm(detailPayload));
        setShowRepublishPrompt(false);
        setPromptHandledTenderId(String(detailPayload.id));
        setShowRepublishModal(true);
      } else if (
        canRepublishTenderFor(detailPayload, currentUser)
        && String(promptHandledTenderId) !== String(detailPayload.id)
      ) {
        setShowRepublishPrompt(true);
      }
    } catch (error) {
      setMessage(error.message || 'Unable to load tender detail.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDetail();
  }, [tenderId]);

  useEffect(() => {
    const requestedTab = location.state?.activeTab;
    if (requestedTab && TABS.some((tab) => tab.id === requestedTab)) {
      setActiveTab(requestedTab);
    }
  }, [location.state]);

  useEffect(() => {
    setShowRepublishPrompt(false);
    setPromptHandledTenderId('');
  }, [tenderId]);

  useEffect(() => {
    if (location.state?.openRepublishModal && detail && canRepublishTenderFor(detail, currentUser)) {
      setRepublishForm(buildRepublishForm(detail));
      setShowRepublishModal(true);
      setShowRepublishPrompt(false);
      setPromptHandledTenderId(String(detail.id));
    }
  }, [currentUser, detail, location.state]);

  const bids = detail?.bids || [];
  const lots = detail?.lots || [];
  const lotsEnabled = tenderUsesLots(detail);
  const awards = detail?.awards || (detail?.award ? [detail.award] : []);
  const awardSummary = lotsEnabled ? awards[0] || null : detail?.award || awards[0] || null;
  const openingReached = detail?.opening_at ? new Date(detail.opening_at).getTime() <= Date.now() : false;
  const reviewActionsAvailable = openingReached && !detail?.submission_open;
  const awardScopeBids = lotsEnabled
    ? bids.filter((bid) => String(bid.lot_id) === String(awardForm.lot))
    : bids;
  const activeAward = lotsEnabled
    ? awards.find((award) => String(award.lot) === String(awardForm.lot)) || null
    : detail?.award || awards[0] || null;
  const visibleMilestones = lotsEnabled ? activeAward?.milestones || [] : detail?.award?.milestones || milestones;
  const evaluationSummary = detail?.evaluation_summary || {};
  const tenderLocked = ['awarded', 'no_awarded'].includes(detail?.status);
  const contractProgressPercent = activeAward?.contract_progress_percent ?? detail?.award?.contract_progress_percent ?? 0;
  const contractStatusValue = activeAward?.contract_status || detail?.award?.contract_status || 'draft';
  const contractSteps = ['draft', 'active', 'in_progress', 'completed'];
  const contractStepIndex = Math.max(contractSteps.indexOf(contractStatusValue), 0);
  const winnerLocked = Boolean(activeAward && contractStatusValue !== 'draft');
  const contractCompleted = contractStatusValue === 'completed';
  const contractFieldLocked = Boolean(activeAward && contractCompleted);
  const contractStatusOptions = winnerLocked
    ? CONTRACT_STATUS_OPTIONS.filter((option) => option.value !== 'draft')
    : CONTRACT_STATUS_OPTIONS;
  const overviewCards = [
    { label: 'Bids Received', value: bids.length },
    { label: 'Evaluated', value: evaluationSummary.evaluated_bids || 0 },
    { label: 'Complaints', value: detail?.complaints?.length || 0 },
    { label: 'Versions', value: detail?.versions?.length || 0 },
    { label: 'Republishes', value: detail?.republish_count || 0 },
  ];

  const scoreRows = useMemo(() => {
    return bids.map((bid) => ({
      id: bid.id,
      bid_reference: bid.bid_reference,
      company_name: bid.company_name || bid.supplier_name,
      score: bid.evaluation?.total_score ?? '-',
      recommendation: bid.evaluation?.recommendation ?? 'under_review',
    }));
  }, [bids]);

  function openEvaluation(bid) {
    setActiveBid(bid);
    setDraft({
      compliance_score: bid.evaluation?.compliance_score ?? 0,
      technical_score: bid.evaluation?.technical_score ?? 0,
      financial_score: bid.evaluation?.financial_score ?? 0,
      recommendation: bid.evaluation?.recommendation ?? 'under_review',
      notes: bid.evaluation?.notes ?? '',
      evaluated_file: null,
    });
  }

  function openEditModal() {
    setEditForm(buildEditForm(detail));
    setCommitteeMembers(
      detail?.committee_members?.length
        ? detail.committee_members.map((member) => ({
            name: member.name || '',
            email: member.email || '',
          }))
        : [createEmptyCommitteeMember()],
    );
    setShowEditModal(true);
  }

  async function handleSaveEvaluation() {
    if (!activeBid) {
      return;
    }
    if (tenderLocked) {
      setMessage('This tender has been awarded and evaluation is locked.');
      return;
    }

    try {
      const formData = new FormData();
      Object.entries(draft).forEach(([key, value]) => {
        if (value === null || value === undefined) {
          return;
        }
        formData.append(key, value);
      });
      await evaluateBid(activeBid.id, formData);
      setActiveBid(null);
      setMessage('Evaluation saved.');
      await loadDetail();
    } catch (error) {
      setMessage(error.message || 'Unable to save evaluation.');
    }
  }

  async function handleRepublishTender(event) {
    event.preventDefault();
    setSavingRepublish(true);
    setMessage('');
    try {
      const formData = new FormData();
      formData.append('mode', republishForm.mode);
      formData.append('closing_at', republishForm.closing_at);
      formData.append('opening_at', republishForm.opening_at);
      formData.append('reason', republishForm.reason);
      if (republishForm.mode === 'scope') {
        formData.append('country_code', republishForm.country_code);
        formData.append('is_international', String(republishForm.is_international));
        formData.append('scope_type', republishForm.scope_type);
        formData.append('application_levels', JSON.stringify(republishForm.application_levels));
        formData.append(
          'scope_states',
          JSON.stringify((republishForm.scope_states_text || '').split(',').map((item) => item.trim()).filter(Boolean)),
        );
        formData.append(
          'scope_cities',
          JSON.stringify((republishForm.scope_cities_text || '').split(',').map((item) => item.trim()).filter(Boolean)),
        );
      }
      await republishTender(tenderId, formData);
      setShowRepublishModal(false);
      setShowRepublishPrompt(false);
      setPromptHandledTenderId(String(tenderId));
      setMessage('Tender republished. Previous bids were cleared.');
      await loadDetail();
    } catch (error) {
      setMessage(error.message || 'Unable to republish tender.');
    } finally {
      setSavingRepublish(false);
    }
  }

  function handleRepublishDecision(shouldRepublish) {
    setShowRepublishPrompt(false);
    setPromptHandledTenderId(String(tenderId));
    if (shouldRepublish) {
      setRepublishForm(buildRepublishForm(detail));
      setShowRepublishModal(true);
    } else {
      setMessage('Tender locked as no awarded. Republish can be decided later.');
    }
  }

  async function handleCreateCriterion(event) {
    event.preventDefault();
    try {
      await createEvaluationCriterion(tenderId, {
        ...criterionForm,
        weight: Number(criterionForm.weight),
        max_score: Number(criterionForm.max_score),
        display_order: Number(criterionForm.display_order),
      });
      setCriterionForm(createEmptyCriterionForm([...criteria, {}]));
      setMessage('Evaluation criterion added.');
      await loadDetail();
    } catch (error) {
      setMessage(error.message || 'Unable to add evaluation criterion.');
    }
  }

  async function handleSaveTender(event) {
    event.preventDefault();
    setSavingEdit(true);
    setMessage('');

    try {
      const normalizedCommitteeMembers = committeeMembers.filter(
        (member) => member.name.trim() && member.email.trim(),
      );
      await patchTender(tenderId, {
        ...editForm,
        committee_members: normalizedCommitteeMembers,
      });
      setShowEditModal(false);
      setMessage('Tender updated successfully.');
      await loadDetail();
    } catch (error) {
      setMessage(error.message || 'Unable to update tender.');
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleCreateLot(event) {
    event.preventDefault();
    try {
      await createTenderLot(tenderId, {
        ...lotForm,
        estimated_value: lotForm.estimated_value || 0,
      });
      setLotForm(createEmptyLotForm());
      setMessage('Lot added successfully.');
      await loadDetail();
    } catch (error) {
      setMessage(error.message || 'Unable to create lot.');
    }
  }

  async function handleCreateClarification(event) {
    event.preventDefault();
    try {
      await createClarification({
        tender: tenderId,
        question: clarificationForm.question,
        is_public: clarificationForm.is_public,
      });
      setClarificationForm(createEmptyClarificationForm());
      setMessage('Clarification submitted.');
      await loadDetail();
    } catch (error) {
      setMessage(error.message || 'Unable to submit clarification.');
    }
  }

  async function handleAnswerClarification(clarificationId) {
    try {
      await answerClarification(clarificationId, answerDrafts[clarificationId] || '');
      setAnswerDrafts((prev) => ({ ...prev, [clarificationId]: '' }));
      setMessage('Clarification answered.');
      await loadDetail();
    } catch (error) {
      setMessage(error.message || 'Unable to answer clarification.');
    }
  }

  async function handleCreateInsight(event) {
    event.preventDefault();
    try {
      await createAiInsight(tenderId, {
        ...insightForm,
        evidence: {},
      });
      setInsightForm(createEmptyInsightForm());
      setMessage('AI insight added.');
      await loadDetail();
    } catch (error) {
      setMessage(error.message || 'Unable to add AI insight.');
    }
  }

  async function handleGenerateInsights() {
    try {
      await generateAiInsights(tenderId, true);
      setMessage('AI insights generated.');
      await loadDetail();
    } catch (error) {
      setMessage(error.message || 'Unable to generate AI insights.');
    }
  }

  async function handleSaveAward(event) {
    event.preventDefault();
    try {
      await upsertAward(tenderId, awardForm);
      setMessage('Award details updated.');
      await loadDetail();
    } catch (error) {
      setMessage(error.message || 'Unable to save award.');
    }
  }

  function handleAwardLotChange(lotId) {
    storeAwardLot(tenderId, lotId);
    setAwardForm(buildAwardForm(detail, lotId));
  }

  async function handleCreateMilestone(event) {
    event.preventDefault();
    try {
      await createMilestone(tenderId, {
        ...milestoneForm,
        lot: lotsEnabled ? awardForm.lot : undefined,
      });
      setMilestoneForm(createEmptyMilestoneForm());
      setMessage('Contract milestone added.');
      await loadDetail();
    } catch (error) {
      setMessage(error.message || 'Unable to add milestone.');
    }
  }

  async function handleToggleMilestone(milestone, nextValue) {
    try {
      await updateMilestone(tenderId, milestone.id, {
        title: milestone.title,
        due_date: milestone.due_date,
        is_completed: nextValue,
        notes: milestone.notes || '',
        lot: lotsEnabled ? awardForm.lot : undefined,
      });
      setMessage(nextValue ? 'Milestone marked complete.' : 'Milestone reopened.');
      await loadDetail();
    } catch (error) {
      setMessage(error.message || 'Unable to update milestone.');
    }
  }

  if (loading) {
    return <LoadingPanel label="Loading tender detail" />;
  }

  if (!detail) {
    return (
      <div className="rounded-[2rem] border border-dashed border-slate-200 bg-white px-6 py-16 text-center text-slate-400">
        {message || 'Tender not found.'}
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <Link to="/tenders" className="inline-flex items-center gap-2 text-sm font-bold text-red-600 hover:underline">
        Back to tenders
      </Link>

      <section className="rounded-[2rem] bg-white p-8 shadow-sm">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.3em] text-red-600">{detail.reference_number}</p>
            <h1 className="mt-3 text-4xl font-black tracking-tight">{detail.title}</h1>
            <p className="mt-3 max-w-3xl text-slate-500">{detail.description}</p>
            <div className="mt-5 flex flex-wrap gap-4 text-sm text-slate-500">
              <span>{detail.sponsoring_department || 'Unassigned department'}</span>
              <span>{detail.category || 'General'}</span>
              <span>Closes {formatRelativeTime(detail.closing_at)}</span>
            </div>
          </div>
          <div className="inline-flex items-center rounded-[1.5rem] bg-red-50 px-5 py-4 text-right">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-red-600">Submissions</p>
              <p className="mt-2 text-3xl font-black tracking-tight text-slate-900">{bids.length}</p>
            </div>
          </div>
        </div>
      </section>

      {message ? (
        <div className="rounded-2xl border border-red-100 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
          {message}
        </div>
      ) : null}

      <section className="grid gap-5 md:grid-cols-2 xl:grid-cols-5">
        {overviewCards.map((card) => (
          <article key={card.label} className="rounded-[1.75rem] border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">{card.label}</p>
            <p className="mt-3 text-3xl font-black tracking-tight">{card.value}</p>
          </article>
        ))}
      </section>

      <nav className="flex flex-wrap gap-3">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 rounded-2xl px-4 py-3 text-sm font-bold transition ${
                activeTab === tab.id ? 'bg-red-600 text-white' : 'bg-white text-slate-600 shadow-sm'
              }`}
            >
              <Icon size={16} />
              {tab.label}
            </button>
          );
        })}
      </nav>

      {activeTab === 'overview' ? (
        <section className="space-y-6 rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
          <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            <DetailCard label="Opening At" value={formatDate(detail.opening_at)} />
            <DetailCard label="Closing At" value={formatDate(detail.closing_at)} />
            <DetailCard label="Status" value={detail.effective_status || detail.status} />
            <DetailCard label="Tender Scope" value={formatTenderScopeLabel(detail)} />
            <DetailCard label="Tender Location" value={formatTenderLocationLabel(detail)} />
            <DetailCard label="Country" value={detail.is_international ? 'International tender' : getCountryName(detail.country_code)} />
            <DetailCard label="Timezone" value={detail.timezone_name} />
            <DetailCard label="Currency" value={detail.currency_code} />
            <DetailCard label="Public Link" value={detail.public_submission_url || 'Not published'} />
            <DetailCard label="Lots" value={lotsEnabled ? (lots.length ? `${lots.length} configured` : 'Enabled, no lots added yet') : 'Disabled'} />
          </div>

          <div className="rounded-[1.5rem] bg-slate-50 p-5">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Assigned Committees</p>
                <p className="mt-2 text-sm text-slate-500">These reviewers are currently assigned to this tender.</p>
              </div>
              <span className="rounded-full bg-white px-3 py-2 text-sm font-semibold text-slate-700 shadow-sm">
                {detail.committee_members?.length || 0} assigned
              </span>
            </div>
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              {detail.committee_members?.length ? (
                detail.committee_members.map((member) => (
                  <div key={`${member.email}-${member.name}`} className="rounded-[1.25rem] border border-slate-200 bg-white p-4">
                    <p className="font-bold text-slate-900">{member.name}</p>
                    <p className="mt-1 text-sm text-slate-500">{member.email}</p>
                  </div>
                ))
              ) : (
                <EmptyState label="No committee members assigned yet." />
              )}
            </div>
          </div>

          {lotsEnabled && awards.length ? (
            <div className="rounded-[1.5rem] bg-slate-50 p-5">
              <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Award Summary</p>
              <div className="mt-4 grid gap-3 md:grid-cols-2">
                {awards.map((award) => (
                  <div key={award.id} className="rounded-[1.25rem] border border-slate-200 bg-white p-4">
                    <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">{award.lot_number || 'Tender-wide'}</p>
                    <p className="mt-1 font-black text-slate-900">{award.lot_title || award.tender_title}</p>
                    <p className="mt-2 text-sm text-slate-500">{award.winning_company}</p>
                    <p className="mt-2 text-sm text-slate-500">
                      {award.contract_status?.replace(/_/g, ' ')} · {award.contract_progress_percent || 0}% complete
                    </p>
                  </div>
                ))}
              </div>
            </div>
          ) : awardSummary ? (
            <div className="rounded-[1.5rem] bg-slate-50 p-5">
              <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Award</p>
              <p className="mt-2 text-lg font-black">{awardSummary.winning_company}</p>
              <p className="mt-1 text-sm text-slate-500">{awardSummary.contract_reference || 'No contract reference yet'}</p>
              <p className="mt-2 text-sm text-slate-500">
                Status: {awardSummary.contract_status?.replace(/_/g, ' ')} · Progress: {awardSummary.contract_progress_percent || 0}%
              </p>
            </div>
          ) : null}

          {awardSummary ? (
            <div className="rounded-[1.5rem] border border-emerald-200 bg-emerald-50 p-5">
              <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-emerald-700">Next Step</p>
              <h3 className="mt-2 text-lg font-black text-emerald-950">
                {awardSummary.contract_status === 'draft'
                  ? 'Set up the contract record and start the lifecycle'
                  : awardSummary.contract_status === 'active'
                    ? 'Move the contract into progress and track milestones'
                    : awardSummary.contract_status === 'in_progress'
                      ? 'Complete the remaining milestones'
                      : 'Contract lifecycle is complete'}
              </h3>
              <p className="mt-2 text-sm text-emerald-900/80">
                {canManageTender || canRepublishTender
                  ? 'Creator and permitted committee members can update contract reference, status, and milestones here.'
                  : 'This section is read-only for your role, but it shows the contract lifecycle and milestone progress for the awarded tender.'}
              </p>
              <div className="mt-4 h-3 overflow-hidden rounded-full bg-white">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all"
                  style={{ width: `${awardSummary.contract_progress_percent || 0}%` }}
                />
              </div>
              {canManageTender ? (
                <button
                  type="button"
                  onClick={() => setActiveTab('contract')}
                  className="mt-4 inline-flex items-center gap-2 rounded-2xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white transition hover:bg-emerald-800"
                >
                  <Pencil size={16} />
                  Open contract forms
                </button>
              ) : null}
              <div className="mt-3 grid gap-2 text-xs font-bold uppercase tracking-[0.2em] text-emerald-800 md:grid-cols-4">
                {['draft', 'active', 'in_progress', 'completed'].map((step) => (
                  <span
                    key={step}
                    className={`rounded-full px-3 py-2 text-center ${awardSummary.contract_status === step ? 'bg-emerald-700 text-white' : 'bg-white/70 text-emerald-700'}`}
                  >
                    {step.replace(/_/g, ' ')}
                  </span>
                ))}
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      {activeTab === 'documents' ? (
        <section className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
          <div className="space-y-3">
            {detail.documents?.length ? (
              detail.documents.map((document) => (
                <a
                  key={document.id}
                  href={document.file_url}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center justify-between rounded-[1.5rem] border border-slate-200 p-4 transition hover:border-red-200"
                >
                  <div>
                    <p className="font-bold text-slate-900">{document.label || document.file_name}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      <p className="text-sm text-slate-500">{document.document_kind}</p>
                      <ScanBadge status={document.virus_scan_status} />
                    </div>
                  </div>
                  <span className="text-sm font-medium text-red-600">Open</span>
                </a>
              ))
            ) : (
              <EmptyState label="No tender documents uploaded." />
            )}
          </div>
        </section>
      ) : null}

      {activeTab === 'bids' ? (
        <section className="overflow-hidden rounded-[2rem] border border-slate-200 bg-white shadow-sm">
          {!reviewActionsAvailable ? (
            <div className="border-b border-amber-200 bg-amber-50 px-6 py-4 text-sm text-amber-900">
              Bid opening has not happened yet. Evaluation and award actions will unlock after {formatDate(detail.opening_at)}.
            </div>
          ) : null}
          <div className="border-b border-slate-200 px-6 py-5">
            <p className="text-lg font-black tracking-tight">Submitted bids</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] text-left">
              <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">
                <tr>
                  <th className="px-6 py-4">Bid</th>
                  <th className="px-6 py-4">Contact</th>
                  <th className="px-6 py-4">Lot</th>
                  <th className="px-6 py-4">Submitted</th>
                  <th className="px-6 py-4">Status</th>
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
                      <td className="px-6 py-5 text-sm text-slate-500">{bid.contact_email || 'No contact email'}</td>
                      <td className="px-6 py-5 text-sm text-slate-500">
                        {bid.lot_title ? `${bid.lot_number} - ${bid.lot_title}` : 'Whole tender'}
                      </td>
                      <td className="px-6 py-5 text-sm text-slate-500">{formatDate(bid.submitted_at)}</td>
                      <td className="px-6 py-5 text-sm font-medium text-slate-600">{bid.status?.replace(/_/g, ' ')}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan="5" className="px-6 py-16 text-center text-slate-400">
                      No bids have been submitted.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {activeTab === 'evaluation' ? (
        <section className="grid gap-6 xl:grid-cols-[0.8fr_1.2fr]">
          <article className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-black tracking-tight">Criteria</h2>
            <div className="mt-4 space-y-3">
              {criteria.length ? (
                criteria.map((criterion) => (
                  <div key={criterion.id} className="rounded-[1.5rem] bg-slate-50 p-4">
                    <p className="font-bold text-slate-900">{criterion.name}</p>
                    <p className="mt-1 text-sm text-slate-500">
                      Weight {criterion.weight}% · Max {criterion.max_score} · Order {criterion.display_order}
                    </p>
                  </div>
                ))
              ) : (
                <EmptyState label="No evaluation criteria configured." />
              )}
            </div>
            {canManageTender ? (
              <form onSubmit={handleCreateCriterion} className="mt-6 space-y-4 rounded-[1.5rem] border border-slate-200 p-4">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-red-600">Configure Criteria</p>
                  <p className="mt-2 text-sm text-slate-500">Add the scoring rules evaluators should use for this tender.</p>
                </div>
                <Field label="Criterion Name">
                  <input
                    value={criterionForm.name}
                    onChange={(event) => setCriterionForm((prev) => ({ ...prev, name: event.target.value }))}
                    className={FORM_CONTROL_CLASS}
                    placeholder="Technical Capacity"
                  />
                </Field>
                <div className="grid gap-4 md:grid-cols-3">
                  <Field label="Weight">
                    <input
                      type="number"
                      min="0"
                      value={criterionForm.weight}
                      onChange={(event) => setCriterionForm((prev) => ({ ...prev, weight: event.target.value }))}
                      className={FORM_CONTROL_CLASS}
                      placeholder="40"
                    />
                  </Field>
                  <Field label="Max Score">
                    <input
                      type="number"
                      min="1"
                      value={criterionForm.max_score}
                      onChange={(event) => setCriterionForm((prev) => ({ ...prev, max_score: event.target.value }))}
                      className={FORM_CONTROL_CLASS}
                    />
                  </Field>
                  <Field label="Display Order">
                    <input
                      type="number"
                      min="1"
                      value={criterionForm.display_order}
                      onChange={(event) => setCriterionForm((prev) => ({ ...prev, display_order: event.target.value }))}
                      className={FORM_CONTROL_CLASS}
                    />
                  </Field>
                </div>
                <button
                  type="submit"
                  className="rounded-2xl border border-slate-200 px-5 py-3 text-sm font-bold text-slate-700 transition hover:border-red-200 hover:text-red-600"
                >
                  Add Criterion
                </button>
              </form>
            ) : null}
          </article>

          <article className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-black tracking-tight">Bid scores</h2>
            <div className="mt-4 space-y-3">
              {scoreRows.length ? (
                scoreRows.map((row) => (
                  <div key={row.id} className="flex flex-col gap-3 rounded-[1.5rem] border border-slate-200 p-4 md:flex-row md:items-center md:justify-between">
                    <div>
                      <p className="font-black">{row.bid_reference}</p>
                      <p className="mt-1 text-sm text-slate-500">{row.company_name}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-2xl font-black">{row.score}</p>
                      <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">
                        {row.recommendation?.replace(/_/g, ' ')}
                      </p>
                    </div>
                  </div>
                ))
              ) : (
                <EmptyState label="No evaluation records yet." />
              )}
            </div>
          </article>
        </section>
      ) : null}

      {activeTab === 'lots' ? (
        <section className="grid gap-6 xl:grid-cols-[1.1fr_0.9fr]">
          <article className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-black tracking-tight">Tender lots</h2>
            {!lotsEnabled ? (
              <div className="mt-4 rounded-[1.5rem] border border-amber-200 bg-amber-50 px-4 py-4 text-sm text-amber-900">
                Lot-based bidding is currently disabled. Creating the first lot here will enable it for this tender.
              </div>
            ) : null}
            <div className="mt-4 space-y-3">
              {lots.length ? (
                lots.map((lot) => (
                  <div key={lot.id} className="rounded-[1.5rem] border border-slate-200 p-4">
                    <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                      <div>
                        <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">{lot.lot_number}</p>
                        <p className="mt-1 text-lg font-black">{lot.title}</p>
                        <p className="mt-2 text-sm text-slate-500">{lot.description || 'No description provided.'}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-semibold text-slate-700">{lot.status}</p>
                        <p className="mt-1 text-sm text-slate-500">{lot.estimated_value}</p>
                      </div>
                    </div>
                  </div>
                ))
              ) : (
                <EmptyState label="No lots configured for this tender yet." />
              )}
            </div>
          </article>

          <article className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-black tracking-tight">{lotsEnabled ? 'Add lot' : 'Enable lots and add first lot'}</h2>
            {canManageTender ? (
              <form onSubmit={handleCreateLot} className="mt-4 space-y-4">
                <Field label="Lot Number">
                  <input value={lotForm.lot_number} onChange={(event) => setLotForm((prev) => ({ ...prev, lot_number: event.target.value }))} className={FORM_CONTROL_CLASS} />
                </Field>
                <Field label="Title">
                  <input value={lotForm.title} onChange={(event) => setLotForm((prev) => ({ ...prev, title: event.target.value }))} className={FORM_CONTROL_CLASS} />
                </Field>
                <Field label="Estimated Value">
                  <input value={lotForm.estimated_value} onChange={(event) => setLotForm((prev) => ({ ...prev, estimated_value: event.target.value }))} className={FORM_CONTROL_CLASS} />
                </Field>
                <Field label="Status">
                  <select value={lotForm.status} onChange={(event) => setLotForm((prev) => ({ ...prev, status: event.target.value }))} className={FORM_CONTROL_CLASS}>
                    <option value="open">Open</option>
                    <option value="closed">Closed</option>
                    <option value="awarded">Awarded</option>
                    <option value="cancelled">Cancelled</option>
                  </select>
                </Field>
                <label className="block">
                  <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Description</span>
                  <textarea value={lotForm.description} onChange={(event) => setLotForm((prev) => ({ ...prev, description: event.target.value }))} rows="4" className={FORM_TEXTAREA_CLASS} />
                </label>
                <button type="submit" className="rounded-2xl bg-red-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-red-700">
                  Create Lot
                </button>
              </form>
            ) : (
              <EmptyState label="Your role can review lots here, but only organization admins can create them." />
            )}
          </article>
        </section>
      ) : null}

      {activeTab === 'clarifications' ? (
        <section className="grid gap-6 xl:grid-cols-[1.1fr_0.9fr]">
          <article className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-black tracking-tight">Clarification threads</h2>
            <div className="mt-4 space-y-4">
              {clarifications.length ? (
                clarifications.map((clarification) => (
                  <div key={clarification.id} className="rounded-[1.5rem] border border-slate-200 p-4">
                    <p className="text-sm font-semibold text-slate-500">{clarification.user}</p>
                    <p className="mt-2 font-bold text-slate-900">{clarification.question}</p>
                    <p className="mt-2 text-sm text-slate-500">{formatDate(clarification.created_at)}</p>
                    {clarification.answer ? (
                      <div className="mt-4 rounded-[1.25rem] bg-slate-50 p-4">
                        <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-red-600">Answer</p>
                        <p className="mt-2 text-sm text-slate-700">{clarification.answer}</p>
                      </div>
                    ) : (
                      <div className="mt-4 space-y-3">
                        {canAnswerClarifications ? (
                          <>
                            <textarea
                              rows="3"
                              value={answerDrafts[clarification.id] || ''}
                              onChange={(event) => setAnswerDrafts((prev) => ({ ...prev, [clarification.id]: event.target.value }))}
                              className={FORM_TEXTAREA_CLASS}
                              placeholder="Write the official answer for this clarification"
                            />
                            <button
                              type="button"
                              onClick={() => handleAnswerClarification(clarification.id)}
                              className="rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold text-slate-700 transition hover:border-red-200 hover:text-red-600"
                            >
                              Publish Answer
                            </button>
                          </>
                        ) : (
                          <p className="text-sm text-slate-400">Answer publishing is available only to the tender creator or committee roles allowed to answer clarifications.</p>
                        )}
                      </div>
                    )}
                  </div>
                ))
              ) : (
                <EmptyState label="No clarifications have been logged yet." />
              )}
            </div>
          </article>

          <article className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-black tracking-tight">New clarification</h2>
            <form onSubmit={handleCreateClarification} className="mt-4 space-y-4">
              <label className="block">
                <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Question</span>
                <textarea
                  rows="5"
                  value={clarificationForm.question}
                  onChange={(event) => setClarificationForm((prev) => ({ ...prev, question: event.target.value }))}
                  className={FORM_TEXTAREA_CLASS}
                  placeholder="Ask a clarification related to this tender"
                />
              </label>
              <label className="inline-flex items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-4">
                <input
                  type="checkbox"
                  checked={clarificationForm.is_public}
                  onChange={(event) => setClarificationForm((prev) => ({ ...prev, is_public: event.target.checked }))}
                />
                <span className="text-sm font-medium text-slate-700">Make this clarification public to suppliers</span>
              </label>
              <button type="submit" className="rounded-2xl bg-red-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-red-700">
                Submit Clarification
              </button>
            </form>
          </article>
        </section>
      ) : null}

      {activeTab === 'insights' ? (
        <section className="grid gap-6 xl:grid-cols-[1.1fr_0.9fr]">
          <article className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-black tracking-tight">AI insights</h2>
                <p className="mt-1 text-sm text-slate-500">Comparison, document, and risk signals attached to this tender.</p>
              </div>
              {canManageTender ? (
                <button
                  type="button"
                  onClick={handleGenerateInsights}
                  className="rounded-2xl bg-slate-900 px-4 py-3 text-sm font-bold text-white transition hover:bg-black"
                >
                  Generate Insights
                </button>
              ) : null}
            </div>
            <div className="mt-4 space-y-3">
              {aiInsights.length ? (
                aiInsights.map((insight) => (
                  <div key={insight.id} className="rounded-[1.5rem] border border-slate-200 p-4">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="rounded-full bg-red-100 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.25em] text-red-600">
                        {insight.insight_type}
                      </span>
                      <span className="rounded-full bg-slate-100 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.25em] text-slate-600">
                        {insight.severity}
                      </span>
                    </div>
                    <p className="mt-3 text-sm text-slate-700">{insight.message}</p>
                    <p className="mt-3 text-xs uppercase tracking-[0.2em] text-slate-400">{formatDate(insight.created_at)}</p>
                  </div>
                ))
              ) : (
                <EmptyState label="No AI insights are available for this tender yet." />
              )}
            </div>
          </article>

          <article className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-black tracking-tight">Add manual insight</h2>
            {canManageTender ? (
              <form onSubmit={handleCreateInsight} className="mt-4 space-y-4">
                <Field label="Insight Type">
                  <select value={insightForm.insight_type} onChange={(event) => setInsightForm((prev) => ({ ...prev, insight_type: event.target.value }))} className={FORM_CONTROL_CLASS}>
                    <option value="comparison">Comparison</option>
                    <option value="document">Document</option>
                    <option value="risk">Risk</option>
                  </select>
                </Field>
                <Field label="Severity">
                  <select value={insightForm.severity} onChange={(event) => setInsightForm((prev) => ({ ...prev, severity: event.target.value }))} className={FORM_CONTROL_CLASS}>
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                  </select>
                </Field>
                <label className="block">
                  <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Message</span>
                  <textarea rows="5" value={insightForm.message} onChange={(event) => setInsightForm((prev) => ({ ...prev, message: event.target.value }))} className={FORM_TEXTAREA_CLASS} />
                </label>
                <button type="submit" className="rounded-2xl bg-red-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-red-700">
                  Save Insight
                </button>
              </form>
            ) : (
              <EmptyState label="This tender is view-only for you. AI insights can be created only by the tender owner workflow team." />
            )}
          </article>
        </section>
      ) : null}

      {activeTab === 'contract' ? (
        <section className="grid gap-6 xl:grid-cols-[1.05fr_0.95fr]">
          <article className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-black tracking-tight">Award details</h2>
            {activeAward ? (
              <div className="mt-4 rounded-[1.5rem] border border-slate-200 bg-slate-50 p-4">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Contract progress</p>
                    <p className="mt-1 text-sm text-slate-600">{contractStatusValue.replace(/_/g, ' ')}</p>
                  </div>
                  <p className="text-sm font-black text-slate-900">{contractProgressPercent || 0}%</p>
                </div>
                <div className="mt-3 h-3 overflow-hidden rounded-full bg-white">
                  <div className="h-full rounded-full bg-red-600 transition-all" style={{ width: `${Math.max(0, Math.min(100, contractProgressPercent || 0))}%` }} />
                </div>
                <div className="mt-4 grid gap-2 sm:grid-cols-4">
                  {contractSteps.map((step, index) => {
                    const isActive = index <= contractStepIndex;
                    return (
                      <div
                        key={step}
                        className={`rounded-2xl border px-3 py-2 text-center text-[11px] font-bold uppercase tracking-[0.25em] ${isActive ? 'border-red-200 bg-red-50 text-red-700' : 'border-slate-200 bg-white text-slate-400'}`}
                      >
                        {step.replace(/_/g, ' ')}
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null}
            {!reviewActionsAvailable ? (
              <div className="mt-4 rounded-[1.5rem] border border-amber-200 bg-amber-50 px-4 py-4 text-sm text-amber-900">
                Awarding is locked until the bid opening time is reached.
              </div>
            ) : null}
            {canManageTender ? (
              <form onSubmit={handleSaveAward} className="mt-4 space-y-4">
                {lotsEnabled ? (
                  <Field label="Lot">
                    <select
                      value={awardForm.lot}
                      onChange={(event) => handleAwardLotChange(event.target.value)}
                      className={FORM_CONTROL_CLASS}
                    >
                      <option value="">Select a lot</option>
                      {lots.map((lot) => (
                        <option key={lot.id} value={lot.id}>
                          {lot.lot_number} - {lot.title}
                        </option>
                      ))}
                    </select>
                  </Field>
                ) : null}
                <Field label="Winning Bid">
                  <select
                    value={awardForm.winning_bid}
                    onChange={(event) => setAwardForm((prev) => ({ ...prev, winning_bid: event.target.value }))}
                    className={FORM_CONTROL_CLASS}
                    disabled={winnerLocked}
                  >
                    <option value="">Select a bid</option>
                    {awardScopeBids.map((bid) => (
                      <option key={bid.id} value={bid.id}>
                        {bid.bid_reference} - {bid.company_name || bid.supplier_name}
                      </option>
                    ))}
                  </select>
                </Field>
                {winnerLocked ? (
                  <p className="text-sm text-slate-500">The winning bid is locked because this lot contract has already started. Use the lot selector to continue another lot award.</p>
                ) : null}
                {contractCompleted ? (
                  <p className="rounded-[1.5rem] border border-emerald-200 bg-emerald-50 px-4 py-4 text-sm text-emerald-900">
                    This contract is complete. Award details and milestones are locked.
                  </p>
                ) : null}
                <Field label="Contract Reference">
                  <input value={awardForm.contract_reference} onChange={(event) => setAwardForm((prev) => ({ ...prev, contract_reference: event.target.value }))} className={FORM_CONTROL_CLASS} disabled={contractFieldLocked} />
                </Field>
                <Field label="Contract Status">
                  <select value={awardForm.contract_status} onChange={(event) => setAwardForm((prev) => ({ ...prev, contract_status: event.target.value }))} className={FORM_CONTROL_CLASS} disabled={contractFieldLocked}>
                    {contractStatusOptions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Progress Percent">
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={awardForm.contract_progress_percent}
                    onChange={(event) => setAwardForm((prev) => ({ ...prev, contract_progress_percent: Number(event.target.value) }))}
                    className={FORM_CONTROL_CLASS}
                    disabled={contractFieldLocked}
                  />
                </Field>
                <label className="block">
                  <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Decision Notes</span>
                  <textarea rows="5" value={awardForm.decision_notes} onChange={(event) => setAwardForm((prev) => ({ ...prev, decision_notes: event.target.value }))} className={FORM_TEXTAREA_CLASS} disabled={contractFieldLocked} />
                </label>
                <button
                  type="submit"
                  disabled={!reviewActionsAvailable || contractFieldLocked}
                  className="rounded-2xl bg-red-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Save Award
                </button>
              </form>
            ) : (
              <div className="mt-4 space-y-4">
                {lotsEnabled && awards.length ? (
                  awards.map((award) => (
                    <div key={award.id} className="rounded-[1.5rem] border border-slate-200 p-4">
                      <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">{award.lot_number || 'Tender-wide'}</p>
                      <p className="mt-1 text-lg font-black text-slate-900">{award.lot_title || award.tender_title}</p>
                      <p className="mt-2 text-sm text-slate-500">{award.winning_company}</p>
                      <p className="mt-2 text-sm text-slate-500">{award.contract_reference || 'No contract reference yet'}</p>
                    </div>
                  ))
                ) : detail.award ? (
                  <>
                    <DetailCard label="Winning Company" value={detail.award.winning_company} />
                    <DetailCard label="Contract Reference" value={detail.award.contract_reference} />
                    <DetailCard label="Contract Status" value={detail.award.contract_status} />
                  </>
                ) : (
                  <EmptyState label="No award record has been created yet." />
                )}
              </div>
            )}
            {canRepublishTender ? (
              <button
                type="button"
                onClick={() => {
                  setShowRepublishPrompt(false);
                  setRepublishForm(buildRepublishForm(detail));
                  setShowRepublishModal(true);
                }}
                className="mt-5 inline-flex items-center gap-2 rounded-2xl bg-slate-900 px-4 py-3 text-sm font-bold text-white transition hover:bg-black"
              >
                <RefreshCw size={16} />
                Republish Tender
              </button>
            ) : null}
            {detail?.status === 'no_awarded' ? (
              <div className="mt-5 rounded-[1.5rem] border border-amber-200 bg-amber-50 px-4 py-4 text-sm text-amber-900">
                No bid was awarded. The tender is locked and can be republished with new closing/opening times and apply-from scope.
              </div>
            ) : null}
          </article>

          <article className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-black tracking-tight">Contract milestones</h2>
            <p className="mt-2 text-sm text-slate-500">
              Contract milestones are the post-award workflow for the winner, covering kickoff, delivery, inspection, payment, and closeout.
            </p>
            {lotsEnabled ? (
              <p className="mt-2 text-sm text-slate-500">Milestones are shown for the currently selected lot award.</p>
            ) : null}
            <div className="mt-4 space-y-3">
              {visibleMilestones.length ? (
                visibleMilestones.map((milestone) => (
                  <div key={milestone.id} className="rounded-[1.5rem] border border-slate-200 p-4">
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <p className="font-bold text-slate-900">{milestone.title}</p>
                        <p className="mt-1 text-xs uppercase tracking-[0.2em] text-slate-400">Milestone</p>
                      </div>
                      <span className={`rounded-full px-3 py-1 text-[11px] font-bold uppercase tracking-[0.25em] ${milestone.is_completed ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                        {milestone.is_completed ? 'Completed' : 'Open'}
                      </span>
                    </div>
                    <p className="mt-2 text-sm text-slate-500">Due {milestone.due_date || 'Not scheduled'}</p>
                    <p className="mt-2 text-sm text-slate-700">{milestone.notes || 'No notes recorded.'}</p>
                    {canManageTender && activeAward ? (
                      <label className="mt-4 inline-flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3">
                        <input
                          type="checkbox"
                          checked={Boolean(milestone.is_completed)}
                          disabled={contractCompleted}
                          onChange={(event) => handleToggleMilestone(milestone, event.target.checked)}
                        />
                        <span className="text-sm font-medium text-slate-700">Mark as completed</span>
                      </label>
                    ) : null}
                  </div>
                ))
              ) : (
                <EmptyState label="No contract milestones have been added yet." />
              )}
            </div>
            {canManageTender && activeAward && !contractCompleted ? (
              <form onSubmit={handleCreateMilestone} className="mt-6 space-y-4 rounded-[1.5rem] bg-slate-50 p-4">
                <Field label="Title">
                  <input value={milestoneForm.title} onChange={(event) => setMilestoneForm((prev) => ({ ...prev, title: event.target.value }))} className={FORM_CONTROL_CLASS} />
                </Field>
                <Field label="Due Date">
                  <input type="date" value={milestoneForm.due_date} onChange={(event) => setMilestoneForm((prev) => ({ ...prev, due_date: event.target.value }))} className={FORM_CONTROL_CLASS} />
                </Field>
                <label className="block">
                  <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Notes</span>
                  <textarea rows="4" value={milestoneForm.notes} onChange={(event) => setMilestoneForm((prev) => ({ ...prev, notes: event.target.value }))} className={FORM_TEXTAREA_CLASS} />
                </label>
                <label className="inline-flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-4">
                  <input type="checkbox" checked={milestoneForm.is_completed} onChange={(event) => setMilestoneForm((prev) => ({ ...prev, is_completed: event.target.checked }))} />
                  <span className="text-sm font-medium text-slate-700">Mark milestone as completed</span>
                </label>
                <button type="submit" className="rounded-2xl border border-slate-200 px-5 py-3 text-sm font-bold text-slate-700 transition hover:border-red-200 hover:text-red-600">
                  Add Milestone
                </button>
              </form>
            ) : null}
          </article>
        </section>
      ) : null}

      {activeTab === 'audit' ? (
        <section className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
          <div className="space-y-3">
            {auditLogs.length ? (
              auditLogs.map((log) => (
                <div key={log.id} className="rounded-[1.5rem] bg-slate-50 p-4">
                  <p className="font-bold text-slate-900">{log.action?.replace(/_/g, ' ')}</p>
                  <p className="mt-1 text-sm text-slate-500">{log.user_name || 'System'}</p>
                  <p className="mt-2 text-xs uppercase tracking-[0.2em] text-slate-400">{formatDate(log.created_at)}</p>
                </div>
              ))
            ) : (
              <EmptyState label="No audit log entries for this tender." />
            )}
          </div>
        </section>
      ) : null}

      {activeBid ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-2xl rounded-[2rem] bg-white p-6 shadow-2xl">
            <div className="mb-6 flex items-start justify-between">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.3em] text-red-600">Evaluate Bid</p>
                <h3 className="mt-2 text-2xl font-black tracking-tight">{activeBid.bid_reference}</h3>
              </div>
              <button
                type="button"
                onClick={() => setActiveBid(null)}
                className="rounded-2xl border border-slate-200 px-4 py-2 text-sm font-bold text-slate-500"
              >
                Close
              </button>
            </div>

            <div className="grid gap-5 md:grid-cols-2">
              {tenderLocked ? (
                <div className="md:col-span-2 rounded-[1.5rem] border border-emerald-200 bg-emerald-50 px-4 py-4 text-sm text-emerald-900">
                  This tender has been awarded. Evaluation is locked.
                </div>
              ) : null}
              <ScoreField
                label="Compliance Score"
                value={draft.compliance_score}
                onChange={(value) => setDraft((prev) => ({ ...prev, compliance_score: value }))}
                disabled={tenderLocked}
              />
              <ScoreField
                label="Technical Score"
                value={draft.technical_score}
                onChange={(value) => setDraft((prev) => ({ ...prev, technical_score: value }))}
                disabled={tenderLocked}
              />
              <ScoreField
                label="Financial Score"
                value={draft.financial_score}
                onChange={(value) => setDraft((prev) => ({ ...prev, financial_score: value }))}
                disabled={tenderLocked}
              />
              <label>
                <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Recommendation</span>
                <select
                  value={draft.recommendation}
                  onChange={(event) => setDraft((prev) => ({ ...prev, recommendation: event.target.value }))}
                  disabled={tenderLocked}
                  required
                  className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 outline-none transition focus:border-red-600"
                >
                  <option value="under_review">Under review</option>
                  <option value="shortlisted">Shortlisted</option>
                  <option value="rejected">Rejected</option>
                  <option value="awarded">Awarded</option>
                </select>
              </label>
              <label className="md:col-span-2">
                <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Notes</span>
                <textarea
                  rows="4"
                  value={draft.notes}
                  onChange={(event) => setDraft((prev) => ({ ...prev, notes: event.target.value }))}
                  disabled={tenderLocked}
                  required
                  className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 outline-none transition focus:border-red-600"
                />
              </label>
              <label className="md:col-span-2">
                <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Evaluated File</span>
                <input
                  type="file"
                  accept=".xls,.xlsx,.csv,.pdf"
                  disabled={tenderLocked}
                  required
                  onChange={(event) => setDraft((prev) => ({ ...prev, evaluated_file: event.target.files?.[0] || null }))}
                  className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 outline-none transition focus:border-red-600"
                />
              </label>
            </div>

            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setActiveBid(null)}
                className="rounded-2xl border border-slate-200 px-5 py-3 text-sm font-bold text-slate-600"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveEvaluation}
                disabled={tenderLocked}
                className="rounded-2xl bg-red-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-red-700"
              >
                Save Evaluation
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {showEditModal ? (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 p-4">
          <div className="mx-auto w-full max-w-5xl rounded-[2rem] bg-white p-6 shadow-2xl">
            <div className="mb-6 flex items-start justify-between gap-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.3em] text-red-600">Edit Tender</p>
                <h2 className="mt-2 text-2xl font-black tracking-tight">{detail.title}</h2>
              </div>
              <button
                type="button"
                onClick={() => setShowEditModal(false)}
                className="rounded-2xl border border-slate-200 px-4 py-2 text-sm font-bold text-slate-500"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleSaveTender} className="space-y-6">
              <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
                <Field label="Title">
                  <input required value={editForm.title} onChange={(event) => setEditForm((prev) => ({ ...prev, title: event.target.value }))} className={FORM_CONTROL_CLASS} />
                </Field>
                <Field label="Reference Number">
                  <input required value={editForm.reference_number} onChange={(event) => setEditForm((prev) => ({ ...prev, reference_number: event.target.value }))} className={FORM_CONTROL_CLASS} />
                </Field>
                <Field label="Department">
                  <input value={editForm.sponsoring_department} onChange={(event) => setEditForm((prev) => ({ ...prev, sponsoring_department: event.target.value }))} className={FORM_CONTROL_CLASS} />
                </Field>
                <Field label="Country Code">
                  {editForm.is_international ? (
                    <div className={`${FORM_CONTROL_CLASS} flex items-center text-slate-500`}>
                      International tender
                    </div>
                  ) : (
                    <CountryCodeSelect
                      value={editForm.country_code}
                      onChange={(value) =>
                        setEditForm((prev) => ({
                          ...prev,
                          country_code: value,
                          timezone_name: value ? getDefaultTimezoneForCountry(value) : prev.timezone_name,
                        }))
                      }
                      placeholder="Search tender country"
                    />
                  )}
                </Field>
                <Field label="Currency">
                  <input value={editForm.currency_code} onChange={(event) => setEditForm((prev) => ({ ...prev, currency_code: event.target.value.toUpperCase() }))} className={FORM_CONTROL_CLASS} />
                </Field>
                <Field label="Timezone">
                  <input value={editForm.timezone_name} onChange={(event) => setEditForm((prev) => ({ ...prev, timezone_name: event.target.value }))} className={FORM_CONTROL_CLASS} />
                </Field>
                <Field label="Category">
                  <input value={editForm.category} onChange={(event) => setEditForm((prev) => ({ ...prev, category: event.target.value }))} className={FORM_CONTROL_CLASS} />
                </Field>
                <Field label="Status">
                  <select value={editForm.status} onChange={(event) => setEditForm((prev) => ({ ...prev, status: event.target.value }))} className={FORM_CONTROL_CLASS}>
                    {STATUS_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <label className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-4">
                  <input
                    type="checkbox"
                    checked={editForm.is_international}
                    onChange={(event) =>
                      setEditForm((prev) => {
                        const checked = event.target.checked;
                        if (checked) {
                          return {
                            ...prev,
                            is_international: true,
                            timezone_name: 'UTC',
                          };
                        }
                        return {
                          ...prev,
                          is_international: false,
                          timezone_name: getDefaultTimezoneForCountry(prev.country_code || 'SO'),
                        };
                      })
                    }
                  />
                  <span className="text-sm font-medium text-slate-700">International tender</span>
                </label>
                <label className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-4">
                  <input
                    type="checkbox"
                    checked={editForm.use_lots}
                    onChange={(event) => setEditForm((prev) => ({ ...prev, use_lots: event.target.checked }))}
                  />
                  <span className="text-sm font-medium text-slate-700">Enable lot-based bidding</span>
                </label>
                <Field label="Closing At">
                  <input type="datetime-local" value={editForm.closing_at} onChange={(event) => setEditForm((prev) => ({ ...prev, closing_at: event.target.value }))} className={FORM_CONTROL_CLASS} />
                </Field>
                <Field label="Opening At">
                  <input type="datetime-local" value={editForm.opening_at} onChange={(event) => setEditForm((prev) => ({ ...prev, opening_at: event.target.value }))} className={FORM_CONTROL_CLASS} />
                </Field>
              </div>

              <label className="block">
                <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Description</span>
                <textarea rows="5" value={editForm.description} onChange={(event) => setEditForm((prev) => ({ ...prev, description: event.target.value }))} className={FORM_TEXTAREA_CLASS} />
              </label>

              {editForm.use_lots ? (
                <div className="rounded-[1.5rem] border border-amber-200 bg-amber-50 px-4 py-4 text-sm text-amber-900">
                  This tender is configured for lot-based bidding. Each supplier submission and award can be tied to a specific lot.
                </div>
              ) : null}

              <label className="inline-flex items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-4">
                <input type="checkbox" checked={editForm.auto_notify_committee} onChange={(event) => setEditForm((prev) => ({ ...prev, auto_notify_committee: event.target.checked }))} />
                <span className="text-sm font-medium text-slate-700">Auto-notify committee after updates</span>
              </label>

              <section className="rounded-[1.75rem] border border-slate-200 p-5">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-red-600">Committee Members</p>
                    <p className="mt-2 text-sm text-slate-500">Edit the assigned reviewers for this tender.</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCommitteeMembers((prev) => [...prev, createEmptyCommitteeMember()])}
                    className="inline-flex items-center gap-2 rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold text-slate-700 transition hover:border-red-200 hover:text-red-600"
                  >
                    <UserPlus size={16} />
                    Add Member
                  </button>
                </div>

                <div className="mt-5 space-y-3">
                  {committeeMembers.map((member, index) => (
                    <div key={`committee-${index}`} className="grid gap-3 md:grid-cols-[1fr_1fr_auto]">
                      <input
                        value={member.name}
                        onChange={(event) =>
                          setCommitteeMembers((prev) =>
                            prev.map((item, itemIndex) =>
                              itemIndex === index ? { ...item, name: event.target.value } : item,
                            ),
                          )
                        }
                        className={FORM_CONTROL_CLASS}
                        placeholder="Member name"
                      />
                      <input
                        type="email"
                        value={member.email}
                        onChange={(event) =>
                          setCommitteeMembers((prev) =>
                            prev.map((item, itemIndex) =>
                              itemIndex === index ? { ...item, email: event.target.value } : item,
                            ),
                          )
                        }
                        className={FORM_CONTROL_CLASS}
                        placeholder="member@example.com"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setCommitteeMembers((prev) =>
                            prev.length === 1 ? [createEmptyCommitteeMember()] : prev.filter((_, itemIndex) => itemIndex !== index),
                          )
                        }
                        className="inline-flex items-center justify-center rounded-2xl border border-slate-200 px-4 py-3 text-slate-500 transition hover:border-red-200 hover:text-red-600"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  ))}
                </div>
              </section>

              <div className="flex justify-end gap-3">
                <button type="button" onClick={() => setShowEditModal(false)} className="rounded-2xl border border-slate-200 px-5 py-3 text-sm font-bold text-slate-600">
                  Cancel
                </button>
                <button type="submit" disabled={savingEdit} className="rounded-2xl bg-red-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-red-700 disabled:opacity-60">
                  {savingEdit ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {showRepublishPrompt ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-xl rounded-[2rem] bg-white p-6 shadow-2xl">
            <p className="text-[11px] font-bold uppercase tracking-[0.3em] text-red-600">Republish Decision</p>
            <h2 className="mt-2 text-2xl font-black tracking-tight">No bid was awarded</h2>
            <p className="mt-3 text-sm text-slate-500">
              This tender is locked. Do you want to republish it with a new closing time, opening time, and supplier application scope?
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

      {showRepublishModal ? (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 p-4">
          <div className="mx-auto w-full max-w-4xl rounded-[2rem] bg-white p-6 shadow-2xl">
            <div className="mb-6 flex items-start justify-between gap-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.3em] text-red-600">Republish Tender</p>
                <h2 className="mt-2 text-2xl font-black tracking-tight">{detail?.reference_number}</h2>
                <p className="mt-1 text-sm text-slate-500">
                  Choose whether to change only the dates or the dates plus where suppliers can apply from.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowRepublishModal(false)}
                className="rounded-2xl border border-slate-200 px-4 py-2 text-sm font-bold text-slate-500"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleRepublishTender} className="space-y-5">
              <div className="grid gap-3 md:grid-cols-2">
                <label className={`rounded-[1.5rem] border px-4 py-4 ${republishForm.mode === 'time' ? 'border-red-300 bg-red-50' : 'border-slate-200 bg-white'}`}>
                  <input
                    type="radio"
                    name="republish_mode"
                    checked={republishForm.mode === 'time'}
                    onChange={() => setRepublishForm((prev) => ({ ...prev, mode: 'time' }))}
                    className="mr-2"
                  />
                  Time only
                  <p className="mt-2 text-sm text-slate-500">Change closing and opening time only.</p>
                </label>
                <label className={`rounded-[1.5rem] border px-4 py-4 ${republishForm.mode === 'scope' ? 'border-red-300 bg-red-50' : 'border-slate-200 bg-white'}`}>
                  <input
                    type="radio"
                    name="republish_mode"
                    checked={republishForm.mode === 'scope'}
                    onChange={() => setRepublishForm((prev) => ({ ...prev, mode: 'scope' }))}
                    className="mr-2"
                  />
                  Time and supplier scope
                  <p className="mt-2 text-sm text-slate-500">Change dates plus where suppliers can apply from.</p>
                </label>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <Field label="Closing At">
                  <input
                    type="datetime-local"
                    value={republishForm.closing_at}
                    onChange={(event) => setRepublishForm((prev) => ({ ...prev, closing_at: event.target.value }))}
                    className={FORM_CONTROL_CLASS}
                    required
                  />
                </Field>
                <Field label="Opening At">
                  <input
                    type="datetime-local"
                    value={republishForm.opening_at}
                    onChange={(event) => setRepublishForm((prev) => ({ ...prev, opening_at: event.target.value }))}
                    className={FORM_CONTROL_CLASS}
                    required
                  />
                </Field>
              </div>

              {republishForm.mode === 'scope' ? (
                <div className="space-y-5 rounded-[1.5rem] border border-slate-200 bg-slate-50 p-5">
                  <div className="grid gap-4 md:grid-cols-2">
                    <Field label="Country">
                      <CountryCodeSelect
                        value={republishForm.country_code}
                        onChange={(value) => setRepublishForm((prev) => ({ ...prev, country_code: value }))}
                      />
                    </Field>
                    <Field label="Scope Type">
                      <select
                        value={republishForm.scope_type}
                        onChange={(event) => setRepublishForm((prev) => ({ ...prev, scope_type: event.target.value }))}
                        className={FORM_CONTROL_CLASS}
                      >
                        <option value="country">Country</option>
                        <option value="international">International</option>
                      </select>
                    </Field>
                  </div>

                  <div>
                    <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Supplier application levels</p>
                    <div className="grid gap-3 md:grid-cols-3">
                      {APPLICATION_LEVEL_OPTIONS.map((level) => (
                        <label key={level} className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-700">
                          <input
                            type="checkbox"
                            checked={republishForm.application_levels.includes(level)}
                            onChange={(event) =>
                              setRepublishForm((prev) => ({
                                ...prev,
                                application_levels: event.target.checked
                                  ? [...new Set([...prev.application_levels, level])]
                                  : prev.application_levels.filter((item) => item !== level),
                              }))
                            }
                          />
                          <span className="capitalize">{level}</span>
                        </label>
                      ))}
                    </div>
                  </div>

                  <div className="grid gap-4 md:grid-cols-2">
                    <label className="block">
                      <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Scope States</span>
                      <textarea
                        rows="3"
                        value={republishForm.scope_states_text}
                        onChange={(event) => setRepublishForm((prev) => ({ ...prev, scope_states_text: event.target.value }))}
                        className={FORM_TEXTAREA_CLASS}
                        placeholder="Banadir, Puntland"
                      />
                    </label>
                    <label className="block">
                      <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Scope Cities</span>
                      <textarea
                        rows="3"
                        value={republishForm.scope_cities_text}
                        onChange={(event) => setRepublishForm((prev) => ({ ...prev, scope_cities_text: event.target.value }))}
                        className={FORM_TEXTAREA_CLASS}
                        placeholder="Mogadishu, Hargeisa"
                      />
                    </label>
                  </div>
                </div>
              ) : null}

              <label className="block">
                <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Reason</span>
                <textarea
                  rows="4"
                  value={republishForm.reason}
                  onChange={(event) => setRepublishForm((prev) => ({ ...prev, reason: event.target.value }))}
                  className={FORM_TEXTAREA_CLASS}
                  placeholder="Why is this tender being republished?"
                />
              </label>

              <div className="flex justify-end gap-3">
                <button type="button" onClick={() => setShowRepublishModal(false)} className="rounded-2xl border border-slate-200 px-5 py-3 text-sm font-bold text-slate-600">
                  Cancel
                </button>
                <button type="submit" disabled={savingRepublish} className="rounded-2xl bg-red-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-red-700 disabled:opacity-50">
                  {savingRepublish ? 'Republishing...' : 'Submit Republish'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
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

function DetailCard({ label, value }) {
  return (
    <div className="rounded-[1.5rem] bg-slate-50 p-4">
      <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">{label}</p>
      <p className="mt-2 break-all text-sm font-medium text-slate-700">{value || 'Not available'}</p>
    </div>
  );
}

function EmptyState({ label }) {
  return <p className="rounded-[1.5rem] border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-400">{label}</p>;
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

function Field({ label, children }) {
  return (
    <label className="block">
      <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">{label}</span>
      {children}
    </label>
  );
}

function ScoreField({ label, value, onChange, disabled = false }) {
  return (
    <label>
      <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">{label}</span>
      <input
        type="number"
        min="0"
        max="100"
        required
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        disabled={disabled}
        className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 outline-none transition focus:border-red-600"
      />
    </label>
  );
}
