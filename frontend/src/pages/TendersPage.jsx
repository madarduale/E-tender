import { useEffect, useMemo, useState } from 'react';
import { BarChart3, Calendar, Clock3, Copy, ExternalLink, FileCheck2, Pencil, Plus, RotateCcw, Search, Send, ShieldCheck, Trash2, Trophy, Upload, UserPlus, XCircle } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import {
  approveTender,
  cancelTender,
  completeTenderReview,
  createTender,
  extendTender,
  fetchTenders,
  patchTender,
  publishTender,
  respondToTenderCommittee,
  startTenderReview,
  submitTenderForApproval,
} from '../api';
import CountryCodeSelect from '../components/CountryCodeSelect';
import PaginationBar from '../components/PaginationBar';
import { BID_REQUIREMENTS } from '../data';
import { hasCommitteeRolePermission, hasUserPermission } from '../permissions';
import { notify } from '../toast';
import { formatDate, formatRelativeTime, formatTenderLocationLabel, formatTenderScopeLabel, getDefaultTimezoneForCountry, getTimezoneOption, matchesDateTimeRange, TIMEZONE_CITY_OPTIONS } from '../utils';
import { FORM_CONTROL_CLASS, FORM_TEXTAREA_CLASS } from '../ui';

function defaultDate(offsetDays) {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  const tz = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - tz).toISOString().slice(0, 16);
}

function createEmptyForm() {
  return {
    title: '',
    sponsoring_department: '',
    use_lots: false,
    country_code: 'SO',
    currency_code: 'USD',
    timezone_name: 'Africa/Mogadishu',
    timezone_offset: '+03:00',
    category: '',
    description: '',
    closing_at: defaultDate(7),
    opening_at: defaultDate(8),
    auto_notify_committee: true,
    is_international: false,
    scope_type: 'country',
    application_levels: ['country'],
    applicant_type: 'both',
    review_duration_days: '3',
    scope_states_text: '',
    scope_cities_text: '',
    location_country_code: 'SO',
    location_levels: ['country'],
    location_states_text: '',
    location_cities_text: '',
    status: 'draft',
  };
}

function createDefaultSubmissionRequirements() {
  return BID_REQUIREMENTS.map((item) => ({
    id: item.id,
    title: item.title,
    description: item.description,
    required: Boolean(item.required),
    included: true,
  }));
}

function createCustomSubmissionRequirement() {
  const id = `custom_${Date.now()}`;
  return {
    id,
    title: '',
    description: '',
    required: true,
    included: true,
    custom: true,
  };
}

function createEmptyCommitteeMember() {
  return { name: '', email: '', role: 'reviewer' };
}

function createEmptyLot() {
  return { lot_number: '', title: '', description: '' };
}

function buildExtendForm(tender) {
  return {
    mode: 'time',
    closing_at: tender?.closing_at ? new Date(tender.closing_at).toISOString().slice(0, 16) : defaultDate(7),
    opening_at: tender?.opening_at ? new Date(tender.opening_at).toISOString().slice(0, 16) : defaultDate(8),
    reason: '',
    country_code: tender?.country_code || 'SO',
    is_international: Boolean(tender?.is_international),
    scope_type: tender?.scope_type || 'country',
    application_levels: tender?.application_levels?.length ? tender.application_levels : ['country'],
    scope_states_text: (tender?.scope_states || []).join(', '),
    scope_cities_text: (tender?.scope_cities || []).join(', '),
  };
}

const STATUS_FILTER_OPTIONS = [
  { value: 'all', label: 'All statuses' },
  { value: 'draft', label: 'Draft' },
  { value: 'review', label: 'Review' },
  { value: 'pending_approval', label: 'Send to approval' },
  { value: 'active', label: 'Active' },
  { value: 'closed', label: 'Closed' },
  { value: 'evaluation', label: 'Evaluation' },
  { value: 'awarded', label: 'Awarded' },
  { value: 'no_awarded', label: 'No awarded' },
  { value: 'cancelled', label: 'Cancelled' },
];

const DOCUMENT_KIND_OPTIONS = [
  { value: 'terms', label: 'Terms & conditions' },
  { value: 'reference', label: 'Reference material' },
  { value: 'extension', label: 'Extension document' },
];

const COMMITTEE_ROLE_OPTIONS = [
  { value: 'chair', label: 'Chair' },
  { value: 'reviewer', label: 'Reviewer' },
  { value: 'evaluator', label: 'Evaluator' },
  { value: 'observer', label: 'Observer' },
];

const APPLICATION_LEVEL_OPTIONS = ['international', 'country', 'state', 'city'];
const LOCATION_LEVEL_OPTIONS = ['country', 'state', 'city'];

function splitCsv(value) {
  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function dispatchNotificationRefresh() {
  window.dispatchEvent(new CustomEvent('notifications:changed'));
}

function toggleLevelSelection(currentLevels, level, enabled) {
  if (enabled) {
    return [...new Set([...currentLevels, level])];
  }
  return currentLevels.filter((item) => item !== level);
}

function findCommitteeRecord(tender, currentUser) {
  if (!currentUser?.email) {
    return null;
  }
  return (tender.committee_members || []).find(
    (member) => member.email?.toLowerCase() === currentUser.email.toLowerCase(),
  );
}

function getTenderReviewMetricValue(tender) {
  if (!tender?.review_deadline_at) {
    return 'Not set';
  }
  const status = tender.effective_status || tender.status;
  if (status && status !== 'draft' && status !== 'review') {
    return 'Reviewed';
  }
  return formatRelativeTime(tender.review_deadline_at);
}

export default function TendersPage({ currentUser }) {
  const location = useLocation();
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState(null);
  const [tenders, setTenders] = useState([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [closingFilter, setClosingFilter] = useState('all');
  const [closingFrom, setClosingFrom] = useState('');
  const [closingTo, setClosingTo] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(6);
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState(createEmptyForm());
  const [committeeMembers, setCommitteeMembers] = useState([createEmptyCommitteeMember()]);
  const [lotDrafts, setLotDrafts] = useState([createEmptyLot()]);
  const [documents, setDocuments] = useState([]);
  const [existingDocuments, setExistingDocuments] = useState([]);
  const [deletedDocumentIds, setDeletedDocumentIds] = useState([]);
  const [submissionRequirements, setSubmissionRequirements] = useState(createDefaultSubmissionRequirements());
  const [saving, setSaving] = useState(false);
  const [editingTender, setEditingTender] = useState(null);
  const [showExtendModal, setShowExtendModal] = useState(false);
  const [extendingTender, setExtendingTender] = useState(null);
  const [extendForm, setExtendForm] = useState(buildExtendForm(null));
  const [savingExtend, setSavingExtend] = useState(false);
  const [rejectModalTender, setRejectModalTender] = useState(null);
  const [rejectForm, setRejectForm] = useState({
    reason: '',
    delegate_name: '',
    delegate_email: '',
  });

  function showMessage(text, tone = 'success') {
    setMessage(null);
    notify(text, tone);
  }

  async function loadTenders() {
    setLoading(true);
    try {
      const payload = await fetchTenders();
      setTenders(payload || []);
    } catch (error) {
      showMessage(error.message || 'Unable to load tenders.', 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadTenders();
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const status = params.get('status');
    const closing = params.get('closing');
    if (status && STATUS_FILTER_OPTIONS.some((option) => option.value === status)) {
      setStatusFilter(status);
    }
    setClosingFilter(closing === 'upcoming' ? 'upcoming' : 'all');
  }, [location.search]);

  const filteredTenders = useMemo(() => {
    const needle = search.toLowerCase();
    return tenders.filter((tender) => {
      const status = tender.effective_status || tender.status;
      const matchesSearch =
        tender.title?.toLowerCase().includes(needle) ||
        tender.reference_number?.toLowerCase().includes(needle);
      const matchesStatus = statusFilter === 'all' || status === statusFilter;
      const closesSoon = tender.closing_at
        && new Date(tender.closing_at).getTime() >= Date.now()
        && new Date(tender.closing_at).getTime() <= Date.now() + (3 * 24 * 60 * 60 * 1000);
      const matchesClosing = closingFilter === 'all' || closesSoon;
      const matchesClosingRange = (!closingFrom && !closingTo)
        || matchesDateTimeRange(tender.closing_at, closingFrom, closingTo);
      return matchesSearch && matchesStatus && matchesClosing && matchesClosingRange;
    });
  }, [closingFilter, closingFrom, closingTo, search, statusFilter, tenders]);

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, closingFilter, closingFrom, closingTo, pageSize]);

  const totalPages = Math.max(Math.ceil(filteredTenders.length / pageSize), 1);

  useEffect(() => {
    if (page > totalPages) {
      setPage(totalPages);
    }
  }, [page, totalPages]);

  const paginatedTenders = useMemo(() => {
    const startIndex = (page - 1) * pageSize;
    return filteredTenders.slice(startIndex, startIndex + pageSize);
  }, [filteredTenders, page, pageSize]);

  const tenderReports = useMemo(() => {
    const totalBids = tenders.reduce((sum, tender) => sum + Number(tender.total_bids || 0), 0);
    const active = tenders.filter((tender) => (tender.effective_status || tender.status) === 'active').length;
    const evaluation = tenders.filter((tender) => {
      const status = tender.effective_status || tender.status;
      return status === 'evaluation' || (tender.opening_at && new Date(tender.opening_at).getTime() <= Date.now() && !tender.submission_open && !['draft', 'review', 'pending_approval', 'cancelled', 'awarded', 'no_awarded'].includes(status));
    }).length;
    const awarded = tenders.filter((tender) => (tender.effective_status || tender.status) === 'awarded').length;
    const upcoming = tenders.filter((tender) => tender.closing_at
      && new Date(tender.closing_at).getTime() >= Date.now()
      && new Date(tender.closing_at).getTime() <= Date.now() + (3 * 24 * 60 * 60 * 1000)).length;
    return { total: tenders.length, totalBids, active, evaluation, awarded, upcoming };
  }, [tenders]);

  const titleSuggestions = useMemo(() => {
    return [...new Set(tenders.map((tender) => tender.title).filter(Boolean))].slice(0, 20);
  }, [tenders]);

  const departmentSuggestions = useMemo(() => {
    return [...new Set(tenders.map((tender) => tender.sponsoring_department).filter(Boolean))].slice(0, 20);
  }, [tenders]);

  const tenderNumberPreview = useMemo(() => {
    const country = form.country_code || 'SO';
    const month = String(new Date().getMonth() + 1).padStart(2, '0');
    return `SCI/ITB/${country}/CO/${month}/AUTO`;
  }, [form.country_code]);

  function resetCreateForm() {
    setForm(createEmptyForm());
    setCommitteeMembers([createEmptyCommitteeMember()]);
    setLotDrafts([createEmptyLot()]);
    setDocuments([]);
    setExistingDocuments([]);
    setDeletedDocumentIds([]);
    setSubmissionRequirements(createDefaultSubmissionRequirements());
    setEditingTender(null);
  }

  function openCreateModal() {
    resetCreateForm();
    setShowCreate(true);
  }

  function openEditModal(tender) {
    setEditingTender(tender);
    setForm({
      title: tender.title || '',
      sponsoring_department: tender.sponsoring_department || '',
      use_lots: Boolean(tender.lots_enabled ?? tender.use_lots),
      country_code: tender.country_code || 'SO',
      currency_code: tender.currency_code || 'USD',
      timezone_name: tender.timezone_name || 'Africa/Mogadishu',
      timezone_offset: tender.timezone_offset || '+03:00',
      category: tender.category || '',
      description: tender.description || '',
      closing_at: tender.closing_at ? new Date(tender.closing_at).toISOString().slice(0, 16) : defaultDate(7),
      opening_at: tender.opening_at ? new Date(tender.opening_at).toISOString().slice(0, 16) : defaultDate(8),
      auto_notify_committee: tender.auto_notify_committee ?? true,
      is_international: Boolean(tender.is_international),
      scope_type: tender.scope_type || (tender.is_international ? 'international' : 'country'),
      application_levels: tender.application_levels?.length
        ? tender.application_levels
        : (tender.is_international ? ['international'] : (tender.scope_cities?.length ? ['country', 'state', 'city'] : tender.scope_states?.length ? ['country', 'state'] : ['country'])),
      applicant_type: tender.applicant_type || 'both',
      review_duration_days: String(tender.review_duration_days || 3),
      scope_states_text: (tender.scope_states || []).join(', '),
      scope_cities_text: (tender.scope_cities || []).join(', '),
      location_country_code: tender.location_country_code || tender.country_code || 'SO',
      location_levels: tender.location_levels?.length ? tender.location_levels : ['country'],
      location_states_text: (tender.location_states || []).join(', '),
      location_cities_text: (tender.location_cities || []).join(', '),
      status: tender.status || 'draft',
    });
    setCommitteeMembers(
      tender.committee_members?.length
        ? tender.committee_members.map((member) => ({
            name: member.name || '',
            email: member.email || '',
            role: member.role || 'reviewer',
          }))
        : [createEmptyCommitteeMember()],
    );
    setLotDrafts(
      tender.lots?.length
        ? tender.lots.map((lot) => ({
            lot_number: lot.lot_number || '',
            title: lot.title || '',
            description: lot.description || '',
          }))
        : [createEmptyLot()],
    );
    setDocuments([]);
    const tenderRequirements = tender.document_requirements?.length ? tender.document_requirements : tender.submission_requirements;
    setSubmissionRequirements(
      (tenderRequirements || []).length
        ? tenderRequirements.map((item) => ({
            id: item.id || item.key,
            title: item.title || item.name,
            description: item.description || '',
            required: Boolean(item.required),
            included: true,
            custom: !BID_REQUIREMENTS.some((requirement) => requirement.id === (item.id || item.key)),
          }))
        : createDefaultSubmissionRequirements(),
    );
    setExistingDocuments(tender.documents || []);
    setDeletedDocumentIds([]);
    setShowCreate(true);
  }

  function openExtendModal(tender) {
    setExtendingTender(tender);
    setExtendForm(buildExtendForm(tender));
    setShowExtendModal(true);
  }

  async function copyPublicLink(path) {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${path}`);
      showMessage('Public tender link copied.');
    } catch {
      showMessage('Unable to copy the public tender link.', 'error');
    }
  }

  async function handleCreate(event) {
    event.preventDefault();
    setSaving(true);
    setMessage('');

    try {
      const normalizedRequirements = submissionRequirements
        .filter((item) => item.included)
        .map(({ id, title, description, required }) => ({
          id,
          title: title.trim() || id,
          description: description.trim(),
          required,
        }));
      const normalizedCommitteeMembers = committeeMembers
        .filter((member) => member.name.trim() && member.email.trim())
        .map((member) => ({
          name: member.name.trim(),
          email: member.email.trim(),
          role: member.role,
        }));
      const normalizedLots = lotDrafts
        .filter((lot) => lot.lot_number.trim() && lot.title.trim())
        .map((lot) => ({
          lot_number: lot.lot_number.trim(),
          title: lot.title.trim(),
          description: lot.description.trim(),
        }));

      const {
        scope_states_text,
        scope_cities_text,
        location_states_text,
        location_cities_text,
        ...baseForm
      } = form;
      const applicationLevels = form.application_levels || [];
      const payload = {
        ...baseForm,
        scope_type: applicationLevels.includes('international') ? 'international' : 'country',
        is_international: applicationLevels.includes('international'),
        application_levels: applicationLevels,
        scope_states: splitCsv(form.scope_states_text),
        scope_cities: splitCsv(form.scope_cities_text),
        location_states: splitCsv(form.location_states_text),
        location_cities: splitCsv(form.location_cities_text),
        committee_members: normalizedCommitteeMembers,
        submission_requirements: normalizedRequirements,
      };
      const editingAllowsLotChanges = !editingTender || editingTender.status === 'draft';
      const editingAllowsDocumentChanges = !editingTender || !['active', 'cancelled', 'awarded', 'no_awarded'].includes(editingTender.status);

      const formData = new FormData();
      Object.entries(payload).forEach(([key, value]) => {
        if (key === 'committee_members' || key === 'submission_requirements' || key === 'scope_states' || key === 'scope_cities' || key === 'application_levels' || key === 'location_states' || key === 'location_cities' || key === 'location_levels') {
          formData.append(key, JSON.stringify(value));
        } else {
          formData.append(key, String(value));
        }
      });
      if (editingAllowsLotChanges) {
        formData.append('lots', JSON.stringify(normalizedLots));
      }
      if (editingAllowsDocumentChanges) {
        formData.append(
          'documents_meta',
          JSON.stringify(
            documents.map((document) => ({
              label: document.label.trim() || document.file.name,
              document_kind: document.document_kind,
            })),
          ),
        );
        formData.append('delete_document_ids', JSON.stringify(deletedDocumentIds));
        documents.forEach((document) => {
          formData.append('documents', document.file);
        });
      }

      if (editingTender) {
        await patchTender(editingTender.id, formData);
      } else {
        await createTender(formData);
      }

      resetCreateForm();
      setShowCreate(false);
      showMessage(editingTender ? 'Tender updated successfully.' : 'Tender created successfully.');
      await loadTenders();
    } catch (error) {
      showMessage(error.message || `Unable to ${editingTender ? 'update' : 'create'} tender.`, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleSubmitExtend(event) {
    event.preventDefault();
    if (!extendingTender) {
      return;
    }
    setSavingExtend(true);
    setMessage(null);
    try {
      const formData = new FormData();
      formData.append('mode', extendForm.mode);
      formData.append('closing_at', extendForm.closing_at);
      formData.append('opening_at', extendForm.opening_at);
      formData.append('reason', extendForm.reason);
      if (extendForm.mode === 'scope') {
        formData.append('country_code', extendForm.country_code);
        formData.append('is_international', String(extendForm.is_international));
        formData.append('scope_type', extendForm.scope_type);
        formData.append('application_levels', JSON.stringify(extendForm.application_levels));
        formData.append('scope_states', JSON.stringify(splitCsv(extendForm.scope_states_text || '')));
        formData.append('scope_cities', JSON.stringify(splitCsv(extendForm.scope_cities_text || '')));
      }
      await extendTender(extendingTender.id, formData);
      setShowExtendModal(false);
      setExtendingTender(null);
      showMessage('Tender extended successfully.');
      await loadTenders();
    } catch (error) {
      showMessage(error.message || 'Unable to extend tender.', 'error');
    } finally {
      setSavingExtend(false);
    }
  }

  async function handleWorkflowAction(action, tender) {
    setMessage(null);
    try {
      if (action === 'review') {
        await startTenderReview(tender.id, { review_duration_days: Number(tender.review_duration_days || 3) });
      } else if (action === 'submit') {
        await submitTenderForApproval(tender.id);
      } else if (action === 'approve') {
        await approveTender(tender.id);
      } else if (action === 'publish') {
        await publishTender(tender.id);
      } else if (action === 'extend') {
        openExtendModal(tender);
        return;
      } else if (action === 'cancel') {
        const reason = window.prompt('Cancellation reason');
        if (!reason) {
          return;
        }
        await cancelTender(tender.id, { confirm: true, reason });
      }

      await loadTenders();
      showMessage('Tender workflow updated.');
    } catch (error) {
      showMessage(error.message || 'Unable to update tender.', 'error');
    }
  }

  async function handleCommitteeAccept(tenderId) {
    setMessage(null);
    try {
      await respondToTenderCommittee(tenderId, { action: 'accept' });
      dispatchNotificationRefresh();
      await loadTenders();
      showMessage('Tender assignment accepted.');
    } catch (error) {
      showMessage(error.message || 'Unable to accept the tender assignment.', 'error');
    }
  }

  async function handleCommitteeReject(tender) {
    setRejectModalTender(tender);
    setRejectForm({
      reason: '',
      delegate_name: '',
      delegate_email: '',
    });
  }

  async function handleCommitteeRejectSubmit(event) {
    event.preventDefault();
    if (!rejectModalTender || !rejectForm.reason.trim() || !rejectForm.delegate_name.trim() || !rejectForm.delegate_email.trim()) {
      return;
    }

    setMessage(null);
    try {
      await respondToTenderCommittee(rejectModalTender.id, {
        action: 'reject',
        reason: rejectForm.reason.trim(),
        delegate_name: rejectForm.delegate_name.trim(),
        delegate_email: rejectForm.delegate_email.trim(),
        delegate_role: findCommitteeRecord(rejectModalTender, currentUser)?.role || 'reviewer',
      });
      dispatchNotificationRefresh();
      await loadTenders();
      setRejectModalTender(null);
      showMessage('Tender assignment delegated.');
    } catch (error) {
      showMessage(error.message || 'Unable to reject and delegate the tender assignment.', 'error');
    }
  }

  async function handleCommitteeReviewed(tenderId) {
    setMessage(null);
    try {
      await completeTenderReview(tenderId);
      dispatchNotificationRefresh();
      await loadTenders();
      showMessage('Your tender review has been marked as completed.');
    } catch (error) {
      showMessage(error.message || 'Unable to complete the tender review.', 'error');
    }
  }

  const canCreateTender = hasUserPermission(currentUser, 'manage_tenders');
  const editingDraft = editingTender?.status === 'draft';
  const editingBeforePublish = !editingTender || !['active', 'cancelled', 'awarded', 'no_awarded'].includes(editingTender.status);
  const applyHasState = form.application_levels.includes('state');
  const applyHasCity = form.application_levels.includes('city');
  const locationHasCountry = form.location_levels.includes('country');
  const locationHasState = form.location_levels.includes('state');
  const locationHasCity = form.location_levels.includes('city');

  if (loading) {
    return <LoadingPanel label="Loading tender registry" />;
  }

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-4 rounded-lg border border-slate-200 bg-white p-5 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-[#E30613]">Tenders</p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-950">Tender registry</h1>
        </div>
        {canCreateTender ? (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#E30613] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#B30510]"
          >
            <Plus size={18} />
            New Tender
          </button>
        ) : null}
      </section>

      <section className="grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <ReportCard icon={BarChart3} label="Total" value={tenderReports.total} />
        <ReportCard icon={FileCheck2} label="Bids" value={tenderReports.totalBids} />
        <ReportCard icon={Clock3} label="Closing Soon" value={tenderReports.upcoming} />
        <ReportCard icon={Trophy} label="Awarded" value={tenderReports.awarded} />
        <ReportCard icon={ShieldCheck} label="Evaluation" value={tenderReports.evaluation} />
      </section>

      <section className="grid gap-4 rounded-lg border border-slate-200 bg-white p-4 shadow-sm md:grid-cols-2 xl:grid-cols-[minmax(0,1.3fr)_220px_220px_minmax(0,1fr)_minmax(0,1fr)]">
        <label className="relative">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-white py-3 pl-11 pr-4 text-sm outline-none transition focus:border-[#E30613]"
            placeholder="Search by title or tender number"
          />
        </label>
        <select
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
          className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm outline-none transition focus:border-[#E30613]"
        >
          {STATUS_FILTER_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <select
          value={closingFilter}
          onChange={(event) => setClosingFilter(event.target.value)}
          className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm outline-none transition focus:border-[#E30613]"
        >
          <option value="all">All deadlines</option>
          <option value="upcoming">Upcoming closing</option>
        </select>
        <label className="block">
          <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Closing From</span>
          <input
            type="datetime-local"
            value={closingFrom}
            onChange={(event) => setClosingFrom(event.target.value)}
            className={FORM_CONTROL_CLASS}
          />
        </label>
        <label className="block">
          <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Closing To</span>
          <input
            type="datetime-local"
            value={closingTo}
            onChange={(event) => setClosingTo(event.target.value)}
            className={FORM_CONTROL_CLASS}
          />
        </label>
      </section>

      <PaginationBar
        page={page}
        totalPages={totalPages}
        totalItems={filteredTenders.length}
        itemLabel={`tender${filteredTenders.length === 1 ? '' : 's'}`}
        pageSize={pageSize}
        pageSizeOptions={[4, 6, 8, 12]}
        onPageSizeChange={setPageSize}
        onPrevious={() => setPage((prev) => Math.max(prev - 1, 1))}
        onNext={() => setPage((prev) => Math.min(prev + 1, totalPages))}
      />

      <section className="grid items-start gap-5 xl:grid-cols-2">
        {paginatedTenders.length ? (
          paginatedTenders.map((tender) => {
            const status = tender.effective_status || tender.status;
            const isCreatedByCurrentUser = tender.created_by === currentUser?.id;
            const adminOwnsThisTender = currentUser?.role !== 'admin' || isCreatedByCurrentUser;
            const isDraftCreator = tender.status === 'draft' && isCreatedByCurrentUser;
            const canEdit = ['draft', 'review', 'pending_approval'].includes(tender.status)
              && adminOwnsThisTender
              && (hasUserPermission(currentUser, 'edit_tenders') || isDraftCreator);
            const canReview = tender.status === 'draft' && adminOwnsThisTender && hasUserPermission(currentUser, 'manage_tenders');
            const canSubmit = tender.status === 'review'
              && adminOwnsThisTender
              && hasUserPermission(currentUser, 'approve_tenders');
            const canApprove = tender.status === 'pending_approval'
              && adminOwnsThisTender
              && !tender.approved_at
              && hasUserPermission(currentUser, 'approve_tenders');
            const canPublish = tender.status === 'pending_approval'
              && adminOwnsThisTender
              && Boolean(tender.approved_at)
              && hasUserPermission(currentUser, 'publish_tenders');
            const canExtend = tender.status === 'active'
              && adminOwnsThisTender
              && new Date(tender.closing_at) > new Date()
              && hasUserPermission(currentUser, 'extend_tenders', hasUserPermission(currentUser, 'publish_tenders'));
            const canCancel = ['review', 'pending_approval', 'active', 'closed'].includes(status)
              && adminOwnsThisTender
              && new Date(tender.closing_at) > new Date()
              && hasUserPermission(currentUser, 'manage_tenders');
            const canRepublish = status === 'no_awarded'
              && adminOwnsThisTender
              && ['super_admin', 'admin', 'source_leader', 'procurement_officer'].includes(currentUser?.role)
              && !(tender.awards || []).length;
            const openingReached = tender.opening_at ? new Date(tender.opening_at).getTime() <= Date.now() : false;
            const canAwardOrContract = openingReached
              && !tender.submission_open
              && adminOwnsThisTender
              && (
                hasUserPermission(currentUser, 'award_tenders')
                || hasUserPermission(currentUser, 'manage_contracts')
                || hasUserPermission(currentUser, 'manage_milestones')
              );
            const myCommitteeRecord = findCommitteeRecord(tender, currentUser);
            const isCommitteeMember = currentUser?.role === 'committee_member' && Boolean(myCommitteeRecord);
            const canCompleteReview = myCommitteeRecord?.decision_status === 'accepted'
              && hasCommitteeRolePermission(currentUser?.organization?.role_permissions, myCommitteeRecord?.role, 'complete_review');

            return (
              <article key={tender.id} className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm transition hover:border-[#E30613] hover:shadow-md">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-slate-500">
                      {tender.reference_number}
                    </p>
                    <h2 className="mt-1 truncate text-lg font-medium tracking-tight text-slate-950">{tender.title}</h2>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Chip>{tender.sponsoring_department || 'Unassigned'}</Chip>
                      <Chip>{tender.applicant_type?.replace(/_/g, ' ') || 'both'}</Chip>
                      <Chip>{formatTenderScopeLabel(tender)}</Chip>
                      <Chip>{formatTenderLocationLabel(tender)}</Chip>
                    </div>
                  </div>
                  <StatusBadge status={status} />
                </div>

                <div className="mt-5 grid items-start gap-3 md:grid-cols-4">
                  <Metric label="Submissions" value={tender.total_bids || 0} />
                  <Metric label="Lots" value={tender.lots_enabled ? `${tender.lots?.length || 0} lots` : 'No lots'} />
                  <Metric label="Evaluated" value={tender.evaluation_completed_count || 0} />
                  <Metric label="Review Date" value={getTenderReviewMetricValue(tender)} />
                </div>

                {tender.lots_enabled && tender.lots?.length ? (
                  <div className="mt-4 grid items-start gap-3 md:grid-cols-2 xl:grid-cols-3">
                    {tender.lots.map((lot) => (
                      <div key={lot.id} className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">{lot.lot_number}</p>
                          <StatusBadge status={lot.status} />
                        </div>
                        <p className="mt-1 truncate text-sm font-medium text-slate-900">{lot.title}</p>
                        <p className="mt-2 text-xs font-medium text-slate-500">{lot.bid_count || 0} bid{Number(lot.bid_count || 0) === 1 ? '' : 's'}</p>
                      </div>
                    ))}
                  </div>
                ) : null}

                {isCommitteeMember ? (
                  <div className="mt-6 rounded-[1.5rem] bg-slate-50 p-4">
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                      <div>
                        <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-red-600">Your Review Assignment</p>
                        <p className="mt-2 text-sm text-slate-600">
                          Status: {myCommitteeRecord.decision_status?.replace(/_/g, ' ') || 'pending'}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-3">
                        {myCommitteeRecord.decision_status === 'pending' ? (
                          <>
                            <button
                              type="button"
                              onClick={() => handleCommitteeAccept(tender.id)}
                              className="rounded-2xl bg-slate-900 px-4 py-3 text-sm font-bold text-white transition hover:bg-black"
                            >
                              Accept
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCommitteeReject(tender)}
                              className="rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold text-slate-700 transition hover:border-red-200 hover:text-red-600"
                            >
                              Reject
                            </button>
                          </>
                        ) : null}
                        {canCompleteReview ? (
                          <button
                            type="button"
                            onClick={() => handleCommitteeReviewed(tender.id)}
                            className="rounded-2xl bg-emerald-600 px-4 py-3 text-sm font-bold text-white transition hover:bg-emerald-700"
                          >
                            Reviewed
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </div>
                ) : null}

                <div className="mt-6 flex flex-wrap items-center gap-3 text-sm text-slate-500">
                  <span className="inline-flex items-center gap-2">
                    <Calendar size={16} className="text-red-600" />
                    {formatDate(tender.closing_at, { withTime: false })}
                  </span>
                  {tender.public_submission_url ? (
                    <>
                      <a
                        href={tender.public_submission_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-2 font-semibold text-red-600"
                      >
                        Public Link
                        <ExternalLink size={14} />
                      </a>
                      <button
                        type="button"
                        onClick={() => copyPublicLink(tender.public_submission_url)}
                        className="inline-flex items-center gap-2 font-semibold text-slate-600 transition hover:text-red-600"
                      >
                        Copy Link
                        <Copy size={14} />
                      </button>
                    </>
                  ) : null}
                </div>

                <div className="mt-6 flex flex-wrap gap-3">
                  <Link
                    to={`/tenders/${tender.id}`}
                    className="rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold text-slate-700 transition hover:border-red-200 hover:text-red-600"
                  >
                    Open Detail
                  </Link>
                  {canRepublish ? (
                    <Link
                      to={`/tenders/${tender.id}`}
                      state={{ openRepublishModal: true }}
                      className="inline-flex items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-bold text-amber-700 transition hover:border-amber-300 hover:bg-amber-100"
                    >
                      <RotateCcw size={16} />
                      Republish
                    </Link>
                  ) : null}
                  {canAwardOrContract ? (
                    <Link
                      to={`/tenders/${tender.id}`}
                      state={{ activeTab: 'contract' }}
                      className="inline-flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-bold text-emerald-700 transition hover:border-emerald-300 hover:bg-emerald-100"
                    >
                      <Trophy size={16} />
                      {(tender.awards || []).length ? 'Continue Contract' : 'Award / Contract'}
                    </Link>
                  ) : null}
                  {canEdit ? (
                    <button
                      type="button"
                      onClick={() => openEditModal(tender)}
                      className="inline-flex items-center gap-2 rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold text-slate-700 transition hover:border-red-200 hover:text-red-600"
                    >
                      <Pencil size={16} />
                      Edit
                    </button>
                  ) : null}
                  {canReview ? <WorkflowButton label="Start Review" icon={Send} onClick={() => handleWorkflowAction('review', tender)} /> : null}
                  {canSubmit ? <WorkflowButton label="Send to Approval" icon={Send} onClick={() => handleWorkflowAction('submit', tender)} /> : null}
                  {canApprove ? <WorkflowButton label="Approve" icon={ShieldCheck} onClick={() => handleWorkflowAction('approve', tender)} /> : null}
                  {canPublish ? <WorkflowButton label="Publish" icon={Upload} onClick={() => handleWorkflowAction('publish', tender)} /> : null}
                  {canExtend ? <WorkflowButton label="Extend" icon={Calendar} onClick={() => handleWorkflowAction('extend', tender)} /> : null}
                  {canCancel ? <WorkflowButton label="Cancel" icon={XCircle} onClick={() => handleWorkflowAction('cancel', tender)} tone="danger" /> : null}
                </div>
              </article>
            );
          })
        ) : (
          <div className="rounded-[2rem] border border-dashed border-slate-200 bg-white px-6 py-16 text-center text-slate-400 xl:col-span-2">
            No tenders match the current filters.
          </div>
        )}
      </section>

      {showCreate ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="max-h-[92vh] w-full max-w-6xl overflow-y-auto rounded-[2rem] bg-white p-6 shadow-2xl">
            <div className="mb-6 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.3em] text-red-600">
                  {editingTender ? 'Edit Tender' : 'Create Tender'}
                </p>
                <h3 className="mt-2 text-2xl font-black tracking-tight">
                  {editingTender ? 'Update tender workflow setup' : 'Tender workflow setup'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowCreate(false);
                  resetCreateForm();
                }}
                className="rounded-2xl border border-slate-200 px-4 py-2 text-sm font-bold text-slate-500"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleCreate} className="space-y-6">
              <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
                <Field label="Title">
                  <>
                    <input
                      required
                      list="tender-title-suggestions"
                      value={form.title}
                      onChange={(event) => setForm((prev) => ({ ...prev, title: event.target.value }))}
                      className={FORM_CONTROL_CLASS}
                    />
                    <datalist id="tender-title-suggestions">
                      {titleSuggestions.map((title) => (
                        <option key={title} value={title} />
                      ))}
                    </datalist>
                  </>
                </Field>
                <Field label="Tender Number">
                  <div className={`${FORM_CONTROL_CLASS} flex items-center text-slate-500`}>
                    {editingTender?.reference_number || tenderNumberPreview}
                  </div>
                </Field>
                <Field label="Department">
                  <>
                    <input
                      list="department-suggestions"
                      value={form.sponsoring_department}
                      onChange={(event) => setForm((prev) => ({ ...prev, sponsoring_department: event.target.value }))}
                      className={FORM_CONTROL_CLASS}
                    />
                    <datalist id="department-suggestions">
                      {departmentSuggestions.map((department) => (
                        <option key={department} value={department} />
                      ))}
                    </datalist>
                  </>
                </Field>
                <Field label="Applicant Type">
                  <select
                    value={form.applicant_type}
                    onChange={(event) => setForm((prev) => ({ ...prev, applicant_type: event.target.value }))}
                    className={FORM_CONTROL_CLASS}
                  >
                    <option value="both">Individuals and companies</option>
                    <option value="individual">Individuals only</option>
                    <option value="company">Companies only</option>
                  </select>
                </Field>
                <Field label="Country Code">
                  <CountryCodeSelect
                    value={form.country_code}
                    onChange={(value) => {
                      const timezoneName = value ? getDefaultTimezoneForCountry(value) : form.timezone_name;
                      const option = getTimezoneOption(timezoneName);
                      setForm((prev) => ({
                        ...prev,
                        country_code: value,
                        location_country_code: prev.location_country_code || value,
                        timezone_name: timezoneName,
                        timezone_offset: option.offset,
                      }));
                    }}
                    placeholder="Search tender country"
                  />
                </Field>
                <Field label="Currency">
                  <input
                    value={form.currency_code}
                    onChange={(event) => setForm((prev) => ({ ...prev, currency_code: event.target.value.toUpperCase() }))}
                    className={FORM_CONTROL_CLASS}
                    placeholder="USD"
                  />
                </Field>
                <Field label="Timezone City">
                  <select
                    value={form.timezone_name}
                    onChange={(event) => {
                      const option = getTimezoneOption(event.target.value);
                      setForm((prev) => ({ ...prev, timezone_name: event.target.value, timezone_offset: option.offset }));
                    }}
                    className={FORM_CONTROL_CLASS}
                  >
                    {TIMEZONE_CITY_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="GMT Offset">
                  <input value={form.timezone_offset} onChange={(event) => setForm((prev) => ({ ...prev, timezone_offset: event.target.value }))} className={FORM_CONTROL_CLASS} />
                </Field>
                <Field label="Category">
                  <input
                    value={form.category}
                    onChange={(event) => setForm((prev) => ({ ...prev, category: event.target.value }))}
                    className={FORM_CONTROL_CLASS}
                  />
                </Field>
                <Field label="Status">
                  <select value={form.status} onChange={(event) => setForm((prev) => ({ ...prev, status: event.target.value }))} className={FORM_CONTROL_CLASS}>
                    <option value="draft">Draft</option>
                  </select>
                </Field>
                <Field label="Review Duration">
                  <select
                    value={form.review_duration_days}
                    onChange={(event) => setForm((prev) => ({ ...prev, review_duration_days: event.target.value }))}
                    className={FORM_CONTROL_CLASS}
                  >
                    {[1, 2, 3, 4, 5].map((day) => (
                      <option key={day} value={day}>
                        {day} day{day === 1 ? '' : 's'}
                      </option>
                    ))}
                  </select>
                </Field>
                <div className="rounded-[1.5rem] border border-slate-200 bg-slate-50 px-4 py-4 md:col-span-2">
                  <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Where Suppliers Can Apply From</p>
                  <div className="mt-3 flex flex-wrap gap-3">
                    {APPLICATION_LEVEL_OPTIONS.map((level) => (
                      <label key={level} className="inline-flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-700">
                        <input
                          type="checkbox"
                          checked={form.application_levels.includes(level)}
                          onChange={(event) =>
                            setForm((prev) => ({
                              ...prev,
                              application_levels: toggleLevelSelection(prev.application_levels, level, event.target.checked),
                              scope_states_text: !event.target.checked && level === 'state' ? '' : prev.scope_states_text,
                              scope_cities_text: !event.target.checked && level === 'city' ? '' : prev.scope_cities_text,
                            }))
                          }
                        />
                        <span className="capitalize">{level}</span>
                      </label>
                    ))}
                  </div>
                </div>
                <label className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-4">
                  <input
                    type="checkbox"
                    checked={form.use_lots}
                    onChange={(event) => setForm((prev) => ({ ...prev, use_lots: event.target.checked }))}
                  />
                  <span className="text-sm font-medium text-slate-700">Enable lots</span>
                </label>
                <Field label="Closing At">
                  <input type="datetime-local" value={form.closing_at} onChange={(event) => setForm((prev) => ({ ...prev, closing_at: event.target.value }))} className={FORM_CONTROL_CLASS} />
                </Field>
                <Field label="Opening At">
                  <input type="datetime-local" value={form.opening_at} onChange={(event) => setForm((prev) => ({ ...prev, opening_at: event.target.value }))} className={FORM_CONTROL_CLASS} />
                </Field>
              </div>

              <div className="grid gap-5 md:grid-cols-2">
                <Field label="Apply From States">
                  <input
                    value={form.scope_states_text}
                    onChange={(event) => setForm((prev) => ({ ...prev, scope_states_text: event.target.value }))}
                    className={FORM_CONTROL_CLASS}
                    placeholder="Banadir, Hirshabelle"
                    disabled={!applyHasState}
                  />
                </Field>
                <Field label="Apply From Cities">
                  <input
                    value={form.scope_cities_text}
                    onChange={(event) => setForm((prev) => ({ ...prev, scope_cities_text: event.target.value }))}
                    className={FORM_CONTROL_CLASS}
                    placeholder="Mogadishu, Jowhar"
                    disabled={!applyHasCity}
                  />
                </Field>
              </div>

              <div className="rounded-[1.5rem] border border-slate-200 bg-slate-50 px-4 py-4">
                <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Where The Tender Is Happening</p>
                <div className="mt-3 flex flex-wrap gap-3">
                  {LOCATION_LEVEL_OPTIONS.map((level) => (
                    <label key={level} className="inline-flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-700">
                      <input
                        type="checkbox"
                        checked={form.location_levels.includes(level)}
                        onChange={(event) =>
                          setForm((prev) => ({
                            ...prev,
                            location_levels: toggleLevelSelection(prev.location_levels, level, event.target.checked),
                            location_country_code: !event.target.checked && level === 'country' ? '' : prev.location_country_code,
                            location_states_text: !event.target.checked && level === 'state' ? '' : prev.location_states_text,
                            location_cities_text: !event.target.checked && level === 'city' ? '' : prev.location_cities_text,
                          }))
                        }
                      />
                      <span className="capitalize">{level}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="grid gap-5 md:grid-cols-2">
                <label className="block">
                  <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Happening Country</span>
                  <CountryCodeSelect
                    value={form.location_country_code}
                    onChange={(value) => setForm((prev) => ({ ...prev, location_country_code: value }))}
                    placeholder="Search tender location country"
                    disabled={!locationHasCountry}
                  />
                </label>
                <Field label="Happening States">
                  <input
                    value={form.location_states_text}
                    onChange={(event) => setForm((prev) => ({ ...prev, location_states_text: event.target.value }))}
                    className={FORM_CONTROL_CLASS}
                    placeholder="Banadir, Hirshabelle"
                    disabled={!locationHasState}
                  />
                </Field>
                <Field label="Happening Cities">
                  <input
                    value={form.location_cities_text}
                    onChange={(event) => setForm((prev) => ({ ...prev, location_cities_text: event.target.value }))}
                    className={FORM_CONTROL_CLASS}
                    placeholder="Mogadishu, Jowhar"
                    disabled={!locationHasCity}
                  />
                </Field>
              </div>

              <label className="block">
                <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Description</span>
                <textarea
                  rows="5"
                  value={form.description}
                  onChange={(event) => setForm((prev) => ({ ...prev, description: event.target.value }))}
                  className={FORM_TEXTAREA_CLASS}
                />
              </label>

              {form.use_lots ? (
                <section className="rounded-[1.75rem] border border-slate-200 p-5">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-red-600">Lots</p>
                      <p className="mt-2 text-sm text-slate-500">
                        {editingTender && !editingDraft
                          ? 'Lots can only be changed while the tender is still in draft.'
                          : 'Add one or more lots. Estimated value is intentionally removed from this workflow.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setLotDrafts((prev) => [...prev, createEmptyLot()])}
                      disabled={Boolean(editingTender) && !editingDraft}
                      className="inline-flex items-center gap-2 rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold text-slate-700 transition hover:border-red-200 hover:text-red-600"
                    >
                      <Plus size={16} />
                      Add Lot
                    </button>
                  </div>
                  <div className="mt-5 space-y-3">
                    {lotDrafts.map((lot, index) => (
                      <div key={`lot-${index}`} className="grid gap-3 md:grid-cols-[0.8fr_1fr_1fr_auto]">
                        <input
                          value={lot.lot_number}
                          disabled={Boolean(editingTender) && !editingDraft}
                          onChange={(event) =>
                            setLotDrafts((prev) => prev.map((item, itemIndex) => (itemIndex === index ? { ...item, lot_number: event.target.value } : item)))
                          }
                          className={FORM_CONTROL_CLASS}
                          placeholder="LOT-1"
                        />
                        <input
                          value={lot.title}
                          disabled={Boolean(editingTender) && !editingDraft}
                          onChange={(event) =>
                            setLotDrafts((prev) => prev.map((item, itemIndex) => (itemIndex === index ? { ...item, title: event.target.value } : item)))
                          }
                          className={FORM_CONTROL_CLASS}
                          placeholder="Lot title"
                        />
                        <input
                          value={lot.description}
                          disabled={Boolean(editingTender) && !editingDraft}
                          onChange={(event) =>
                            setLotDrafts((prev) => prev.map((item, itemIndex) => (itemIndex === index ? { ...item, description: event.target.value } : item)))
                          }
                          className={FORM_CONTROL_CLASS}
                          placeholder="Lot description"
                        />
                        <button
                          type="button"
                          disabled={Boolean(editingTender) && !editingDraft}
                          onClick={() => setLotDrafts((prev) => (prev.length === 1 ? [createEmptyLot()] : prev.filter((_, itemIndex) => itemIndex !== index)))}
                          className="inline-flex items-center justify-center rounded-2xl border border-slate-200 px-4 py-3 text-slate-500 transition hover:border-red-200 hover:text-red-600"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              ) : null}

              <label className="inline-flex items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-4">
                <input
                  type="checkbox"
                  checked={form.auto_notify_committee}
                  onChange={(event) => setForm((prev) => ({ ...prev, auto_notify_committee: event.target.checked }))}
                />
                <span className="text-sm font-medium text-slate-700">Send email and in-app notifications to committee members</span>
              </label>

              <section className="rounded-[1.75rem] border border-slate-200 p-5">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-red-600">Supplier Upload Rules</p>
                    <p className="mt-2 text-sm text-slate-500">Create the exact document list suppliers must upload for this tender.</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSubmissionRequirements((prev) => [...prev, createCustomSubmissionRequirement()])}
                    className="inline-flex items-center justify-center gap-2 rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold text-slate-700 transition hover:border-red-200 hover:text-red-600"
                  >
                    <Plus size={16} />
                    Add Document
                  </button>
                </div>

                <div className="mt-5 space-y-4">
                  {submissionRequirements.map((item, index) => (
                    <div key={item.id} className="rounded-[1.5rem] border border-slate-200 p-4">
                      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                        <div className="space-y-3 flex-1">
                          <div className="flex flex-wrap items-center gap-3">
                            <label className="inline-flex items-center gap-2 text-sm font-semibold text-slate-700">
                              <input
                                type="checkbox"
                                checked={item.included}
                                onChange={(event) =>
                                  setSubmissionRequirements((prev) =>
                                    prev.map((entry, entryIndex) =>
                                      entryIndex === index ? { ...entry, included: event.target.checked } : entry,
                                    ),
                                  )
                                }
                              />
                              Include
                            </label>
                            <label className="inline-flex items-center gap-2 text-sm font-semibold text-slate-700">
                              <input
                                type="checkbox"
                                checked={item.required}
                                disabled={!item.included}
                                onChange={(event) =>
                                  setSubmissionRequirements((prev) =>
                                    prev.map((entry, entryIndex) =>
                                      entryIndex === index ? { ...entry, required: event.target.checked } : entry,
                                    ),
                                  )
                                }
                              />
                              Required
                            </label>
                            {item.custom ? (
                              <button
                                type="button"
                                onClick={() => setSubmissionRequirements((prev) => prev.filter((_, entryIndex) => entryIndex !== index))}
                                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-500 transition hover:border-red-200 hover:text-red-600"
                              >
                                <Trash2 size={14} />
                                Remove
                              </button>
                            ) : null}
                          </div>

                          <input
                            value={item.title}
                            disabled={!item.included}
                            onChange={(event) =>
                              setSubmissionRequirements((prev) =>
                                prev.map((entry, entryIndex) =>
                                  entryIndex === index ? { ...entry, title: event.target.value } : entry,
                                ),
                              )
                            }
                            className={FORM_CONTROL_CLASS}
                            placeholder="Document label shown to suppliers"
                          />
                          <textarea
                            rows="2"
                            value={item.description}
                            disabled={!item.included}
                            onChange={(event) =>
                              setSubmissionRequirements((prev) =>
                                prev.map((entry, entryIndex) =>
                                  entryIndex === index ? { ...entry, description: event.target.value } : entry,
                                ),
                              )
                            }
                            className={FORM_TEXTAREA_CLASS}
                            placeholder="Explain what the supplier should upload"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              <section className="rounded-[1.75rem] border border-slate-200 p-5">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-red-600">Committee Members</p>
                    <p className="mt-2 text-sm text-slate-500">Add the review team and define what each member should do for this tender.</p>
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
                    <div key={`member-${index}`} className="grid gap-3 md:grid-cols-[1fr_1fr_0.8fr_auto]">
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
                      <select
                        value={member.role}
                        onChange={(event) =>
                          setCommitteeMembers((prev) =>
                            prev.map((item, itemIndex) =>
                              itemIndex === index ? { ...item, role: event.target.value } : item,
                            ),
                          )
                        }
                        className={FORM_CONTROL_CLASS}
                      >
                        {COMMITTEE_ROLE_OPTIONS.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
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

              <section className="rounded-[1.75rem] border border-slate-200 p-5">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-red-600">Tender Documents</p>
                    <p className="mt-2 text-sm text-slate-500">
                      {editingTender && !editingBeforePublish
                        ? 'Published or completed tenders cannot change tender documents.'
                        : 'Tender documents can be added, replaced, or removed until the tender is published.'}
                    </p>
                  </div>
                  {editingBeforePublish ? (
                    <label className="inline-flex cursor-pointer items-center gap-2 rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold text-slate-700 transition hover:border-red-200 hover:text-red-600">
                      <Upload size={16} />
                      Select Files
                      <input
                        type="file"
                        multiple
                        className="hidden"
                        onChange={(event) => {
                          const selectedFiles = Array.from(event.target.files || []);
                          setDocuments(
                            selectedFiles.map((file) => ({
                              file,
                              label: file.name.replace(/\.[^/.]+$/, ''),
                              document_kind: 'terms',
                            })),
                          );
                        }}
                      />
                    </label>
                  ) : (
                    <span className="rounded-2xl bg-slate-100 px-4 py-3 text-sm font-medium text-slate-500">
                      Document editing locked
                    </span>
                  )}
                </div>

                {existingDocuments.length ? (
                  <div className="mt-5 space-y-3">
                    {existingDocuments.map((document) => (
                      <div key={document.id} className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-4 md:flex-row md:items-center md:justify-between">
                        <div>
                          <p className="text-sm font-semibold text-slate-700">{document.label || document.file_name}</p>
                          <p className="mt-1 text-sm text-slate-500">{document.document_kind}</p>
                        </div>
                        {editingBeforePublish ? (
                          <button
                            type="button"
                            onClick={() => {
                              setDeletedDocumentIds((prev) => [...new Set([...prev, document.id])]);
                              setExistingDocuments((prev) => prev.filter((item) => item.id !== document.id));
                            }}
                            className="inline-flex items-center justify-center rounded-2xl border border-slate-200 px-4 py-3 text-slate-500 transition hover:border-red-200 hover:text-red-600"
                          >
                            <Trash2 size={16} />
                          </button>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : null}

                {documents.length ? (
                  <div className="mt-5 space-y-3">
                    {documents.map((document, index) => (
                      <div key={`${document.file.name}-${index}`} className="grid gap-3 md:grid-cols-[1.2fr_0.8fr_auto]">
                        <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
                          <p className="text-sm font-semibold text-slate-700">{document.file.name}</p>
                          <input
                            value={document.label}
                            onChange={(event) =>
                              setDocuments((prev) =>
                                prev.map((item, itemIndex) =>
                                  itemIndex === index ? { ...item, label: event.target.value } : item,
                                ),
                              )
                            }
                            className="mt-3 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none transition focus:border-red-600 focus:shadow-[0_0_0_3px_rgba(220,38,38,0.08)]"
                            placeholder="Document label"
                          />
                        </div>
                        <select
                          value={document.document_kind}
                          onChange={(event) =>
                            setDocuments((prev) =>
                              prev.map((item, itemIndex) =>
                                itemIndex === index ? { ...item, document_kind: event.target.value } : item,
                              ),
                            )
                          }
                          className={FORM_CONTROL_CLASS}
                        >
                          {DOCUMENT_KIND_OPTIONS.map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => setDocuments((prev) => prev.filter((_, itemIndex) => itemIndex !== index))}
                          className="inline-flex items-center justify-center rounded-2xl border border-slate-200 px-4 py-3 text-slate-500 transition hover:border-red-200 hover:text-red-600"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : !existingDocuments.length ? (
                  <p className="mt-5 text-sm text-slate-500">No files selected yet.</p>
                ) : null}
              </section>

              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setShowCreate(false);
                    resetCreateForm();
                  }}
                  className="rounded-2xl border border-slate-200 px-5 py-3 text-sm font-bold text-slate-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-2xl bg-red-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-red-700 disabled:opacity-60"
                >
                  {saving ? 'Saving...' : editingTender ? 'Save Changes' : 'Create Tender'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {rejectModalTender ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-xl rounded-[1.5rem] bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.3em] text-[#E30613]">Reject Assignment</p>
                <h3 className="mt-2 text-2xl font-black tracking-tight text-slate-950">{rejectModalTender.reference_number}</h3>
                <p className="mt-1 text-sm text-slate-500">Provide the reason and delegate this committee review to another user.</p>
              </div>
              <button
                type="button"
                onClick={() => setRejectModalTender(null)}
                className="rounded-2xl border border-slate-200 px-4 py-2 text-sm font-bold text-slate-500 transition hover:border-red-200 hover:text-[#E30613]"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleCommitteeRejectSubmit} className="mt-6 space-y-4">
              <Field label="Reason">
                <textarea
                  required
                  rows="4"
                  value={rejectForm.reason}
                  onChange={(event) => setRejectForm((prev) => ({ ...prev, reason: event.target.value }))}
                  className={FORM_TEXTAREA_CLASS}
                  placeholder="Reason for rejecting this assignment"
                />
              </Field>
              <Field label="Delegate User">
                <input
                  required
                  value={rejectForm.delegate_name}
                  onChange={(event) => setRejectForm((prev) => ({ ...prev, delegate_name: event.target.value }))}
                  className={FORM_CONTROL_CLASS}
                  placeholder="Full name"
                />
              </Field>
              <Field label="Delegate Email">
                <input
                  required
                  type="email"
                  value={rejectForm.delegate_email}
                  onChange={(event) => setRejectForm((prev) => ({ ...prev, delegate_email: event.target.value }))}
                  className={FORM_CONTROL_CLASS}
                  placeholder="delegate@example.com"
                />
              </Field>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setRejectModalTender(null)}
                  className="rounded-2xl border border-slate-200 px-5 py-3 text-sm font-bold text-slate-600 transition hover:border-red-200 hover:text-[#E30613]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-2xl bg-[#E30613] px-5 py-3 text-sm font-bold text-white transition hover:bg-[#B30510]"
                >
                  Reject and Delegate
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {showExtendModal ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-4xl rounded-[2rem] bg-white p-6 shadow-2xl">
            <div className="mb-6 flex items-start justify-between gap-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.3em] text-red-600">Extend Tender</p>
                <h3 className="mt-2 text-2xl font-black tracking-tight">{extendingTender?.reference_number}</h3>
                <p className="mt-1 text-sm text-slate-500">Choose whether you want to change only the time or the time plus supplier application scope.</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowExtendModal(false);
                  setExtendingTender(null);
                }}
                className="rounded-2xl border border-slate-200 px-4 py-2 text-sm font-bold text-slate-500"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleSubmitExtend} className="space-y-5">
              <div className="grid gap-3 md:grid-cols-2">
                <label className={`rounded-[1.5rem] border px-4 py-4 ${extendForm.mode === 'time' ? 'border-red-300 bg-red-50' : 'border-slate-200 bg-white'}`}>
                  <input
                    type="radio"
                    name="extend_mode"
                    checked={extendForm.mode === 'time'}
                    onChange={() => setExtendForm((prev) => ({ ...prev, mode: 'time' }))}
                    className="mr-2"
                  />
                  Time only
                  <p className="mt-2 text-sm text-slate-500">Edit closing and opening time only.</p>
                </label>
                <label className={`rounded-[1.5rem] border px-4 py-4 ${extendForm.mode === 'scope' ? 'border-red-300 bg-red-50' : 'border-slate-200 bg-white'}`}>
                  <input
                    type="radio"
                    name="extend_mode"
                    checked={extendForm.mode === 'scope'}
                    onChange={() => setExtendForm((prev) => ({ ...prev, mode: 'scope' }))}
                    className="mr-2"
                  />
                  Time and supplier scope
                  <p className="mt-2 text-sm text-slate-500">Edit the dates and where suppliers can apply from.</p>
                </label>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <Field label="Closing At">
                  <input
                    type="datetime-local"
                    value={extendForm.closing_at}
                    onChange={(event) => setExtendForm((prev) => ({ ...prev, closing_at: event.target.value }))}
                    className={FORM_CONTROL_CLASS}
                    required
                  />
                </Field>
                <Field label="Opening At">
                  <input
                    type="datetime-local"
                    value={extendForm.opening_at}
                    onChange={(event) => setExtendForm((prev) => ({ ...prev, opening_at: event.target.value }))}
                    className={FORM_CONTROL_CLASS}
                    required
                  />
                </Field>
              </div>

              {extendForm.mode === 'scope' ? (
                <div className="space-y-5 rounded-[1.5rem] border border-slate-200 bg-slate-50 p-5">
                  <div className="grid gap-4 md:grid-cols-2">
                    <Field label="Country">
                      <CountryCodeSelect
                        value={extendForm.country_code}
                        onChange={(value) => setExtendForm((prev) => ({ ...prev, country_code: value }))}
                      />
                    </Field>
                    <Field label="Scope Type">
                      <select
                        value={extendForm.scope_type}
                        onChange={(event) => setExtendForm((prev) => ({ ...prev, scope_type: event.target.value }))}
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
                            checked={extendForm.application_levels.includes(level)}
                            onChange={(event) =>
                              setExtendForm((prev) => ({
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
                        value={extendForm.scope_states_text}
                        onChange={(event) => setExtendForm((prev) => ({ ...prev, scope_states_text: event.target.value }))}
                        className={FORM_TEXTAREA_CLASS}
                        placeholder="Banadir, Puntland"
                      />
                    </label>
                    <label className="block">
                      <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Scope Cities</span>
                      <textarea
                        rows="3"
                        value={extendForm.scope_cities_text}
                        onChange={(event) => setExtendForm((prev) => ({ ...prev, scope_cities_text: event.target.value }))}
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
                  value={extendForm.reason}
                  onChange={(event) => setExtendForm((prev) => ({ ...prev, reason: event.target.value }))}
                  className={FORM_TEXTAREA_CLASS}
                  placeholder="Why is this tender being extended?"
                />
              </label>

              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setShowExtendModal(false);
                    setExtendingTender(null);
                  }}
                  className="rounded-2xl border border-slate-200 px-5 py-3 text-sm font-bold text-slate-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingExtend}
                  className="rounded-2xl bg-red-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-red-700 disabled:opacity-50"
                >
                  {savingExtend ? 'Extending...' : 'Submit Extension'}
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

function StatusBadge({ status }) {
  const tones = {
    draft: 'border-slate-200 bg-slate-50 text-slate-600',
    review: 'border-red-200 bg-red-50 text-[#E30613]',
    pending_approval: 'border-slate-300 bg-white text-slate-800',
    active: 'border-slate-900 bg-slate-900 text-white',
    closed: 'border-slate-200 bg-slate-100 text-slate-700',
    evaluation: 'border-slate-900 bg-slate-900 text-white',
    awarded: 'border-slate-900 bg-slate-900 text-white',
    no_awarded: 'border-red-200 bg-red-50 text-[#E30613]',
    cancelled: 'border-red-200 bg-red-50 text-[#E30613]',
    open: 'border-slate-900 bg-slate-900 text-white',
  };

  return (
    <span className={`inline-flex rounded-full border px-3 py-1 text-[10px] font-medium uppercase tracking-[0.16em] ${tones[status] || 'border-slate-200 bg-slate-50 text-slate-600'}`}>
      {status?.replace(/_/g, ' ') || 'unknown'}
    </span>
  );
}

function Chip({ children }) {
  return (
    <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[11px] font-medium text-slate-600">
      {children}
    </span>
  );
}

function ReportCard({ icon: Icon, label, value }) {
  return (
    <article className="self-start rounded-lg border border-slate-200 bg-white p-4 shadow-sm transition hover:border-[#E30613]">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-slate-500">{label}</p>
        <Icon size={17} className="text-[#E30613]" />
      </div>
      <p className="mt-3 text-2xl font-semibold tracking-tight text-slate-950">{value}</p>
    </article>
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

function WorkflowButton({ label, icon: Icon, onClick, tone = 'dark' }) {
  const tones = {
    dark: 'bg-slate-900 hover:bg-black text-white',
    danger: 'bg-rose-600 hover:bg-rose-700 text-white',
  };

  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-2 rounded-2xl px-4 py-3 text-sm font-bold transition ${tones[tone] || tones.dark}`}
    >
      <Icon size={16} />
      {label}
    </button>
  );
}

function Field({ label, children }) {
  return (
    <label>
      <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">{label}</span>
      {children}
    </label>
  );
}
