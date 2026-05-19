import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ClipboardList, Filter, Scale, Search } from 'lucide-react';
import {
  createComplaint,
  fetchComplaints,
  fetchPublicTenders,
  fetchTenders,
  updateComplaintStatus,
} from '../api';
import PaginationBar from '../components/PaginationBar';
import { formatDate, matchesDateTimeRange } from '../utils';
import { FORM_CONTROL_CLASS, FORM_TEXTAREA_CLASS } from '../ui';

const STATUS_OPTIONS = [
  { value: 'all', label: 'All statuses' },
  { value: 'open', label: 'Open' },
  { value: 'reviewing', label: 'Reviewing' },
  { value: 'resolved', label: 'Resolved' },
];

export default function ComplaintsPage({ currentUser }) {
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [complaints, setComplaints] = useState([]);
  const [tenders, setTenders] = useState([]);
  const [selectedTenderId, setSelectedTenderId] = useState('all');
  const [selectedStatus, setSelectedStatus] = useState('all');
  const [search, setSearch] = useState('');
  const [createdFrom, setCreatedFrom] = useState('');
  const [createdTo, setCreatedTo] = useState('');
  const [overviewPage, setOverviewPage] = useState(1);
  const [overviewPageSize, setOverviewPageSize] = useState(6);
  const [complaintPage, setComplaintPage] = useState(1);
  const [complaintPageSize, setComplaintPageSize] = useState(5);
  const [savingComplaintId, setSavingComplaintId] = useState(null);
  const [actionDrafts, setActionDrafts] = useState({});
  const [form, setForm] = useState({ tender: '', summary: '', details: '' });
  const isSupplier = currentUser?.role === 'supplier';
  const reportsOnly = ['admin', 'super_admin'].includes(currentUser?.role);
  const canResolveComplaints = !isSupplier && !reportsOnly;

  useEffect(() => {
    async function loadData() {
      setLoading(true);
      setMessage('');

      try {
        const [complaintPayload, tenderPayload] = await Promise.all([
          fetchComplaints(),
          isSupplier ? fetchPublicTenders() : fetchTenders(),
        ]);
        const nextComplaints = complaintPayload || [];
        setComplaints(nextComplaints);
        setTenders(tenderPayload || []);
        setActionDrafts(
          nextComplaints.reduce((accumulator, complaint) => ({
            ...accumulator,
            [complaint.id]: {
              status: complaint.status || 'open',
              notes: '',
            },
          }), {}),
        );
      } catch (error) {
        setMessage(error.message || 'Unable to load complaints.');
      } finally {
        setLoading(false);
      }
    }

    loadData();
  }, [isSupplier]);

  const filteredComplaints = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return complaints.filter((complaint) => {
      const matchesTender = selectedTenderId === 'all' || String(complaint.tender) === String(selectedTenderId);
      const matchesStatus = selectedStatus === 'all' || complaint.status === selectedStatus;
      const matchesSearch = !needle
        || complaint.summary?.toLowerCase().includes(needle)
        || complaint.tender_reference?.toLowerCase().includes(needle)
        || complaint.tender_title?.toLowerCase().includes(needle)
        || complaint.supplier_name?.toLowerCase().includes(needle)
        || complaint.supplier_email?.toLowerCase().includes(needle);
      const matchesCreatedAt = (!createdFrom && !createdTo)
        || matchesDateTimeRange(complaint.created_at, createdFrom, createdTo);
      return matchesTender && matchesStatus && matchesSearch && matchesCreatedAt;
    });
  }, [complaints, createdFrom, createdTo, search, selectedStatus, selectedTenderId]);

  const complaintOverview = useMemo(() => {
    const rows = new Map();
    filteredComplaints.forEach((complaint) => {
      const key = String(complaint.tender);
      const current = rows.get(key) || {
        tender: complaint.tender,
        tender_reference: complaint.tender_reference,
        tender_title: complaint.tender_title,
        total: 0,
        open: 0,
        reviewing: 0,
        resolved: 0,
      };
      current.total += 1;
      current[complaint.status || 'open'] += 1;
      rows.set(key, current);
    });
    return [...rows.values()];
  }, [filteredComplaints]);

  useEffect(() => {
    setOverviewPage(1);
    setComplaintPage(1);
  }, [selectedTenderId, selectedStatus, search, createdFrom, createdTo, overviewPageSize, complaintPageSize]);

  const overviewTotalPages = Math.max(Math.ceil(complaintOverview.length / overviewPageSize), 1);
  const complaintTotalPages = Math.max(Math.ceil(filteredComplaints.length / complaintPageSize), 1);

  useEffect(() => {
    if (overviewPage > overviewTotalPages) {
      setOverviewPage(overviewTotalPages);
    }
  }, [overviewPage, overviewTotalPages]);

  useEffect(() => {
    if (complaintPage > complaintTotalPages) {
      setComplaintPage(complaintTotalPages);
    }
  }, [complaintPage, complaintTotalPages]);

  const paginatedOverview = useMemo(() => {
    const startIndex = (overviewPage - 1) * overviewPageSize;
    return complaintOverview.slice(startIndex, startIndex + overviewPageSize);
  }, [complaintOverview, overviewPage, overviewPageSize]);

  const paginatedComplaints = useMemo(() => {
    const startIndex = (complaintPage - 1) * complaintPageSize;
    return filteredComplaints.slice(startIndex, startIndex + complaintPageSize);
  }, [complaintPage, complaintPageSize, filteredComplaints]);

  async function handleCreateComplaint(event) {
    event.preventDefault();
    try {
      const created = await createComplaint(form);
      setComplaints((prev) => [created, ...prev]);
      setActionDrafts((prev) => ({
        ...prev,
        [created.id]: {
          status: created.status || 'open',
          notes: '',
        },
      }));
      setForm({ tender: '', summary: '', details: '' });
      setMessage('Complaint submitted.');
    } catch (error) {
      setMessage(error.message || 'Unable to submit complaint.');
    }
  }

  async function handleComplaintAction(complaintId) {
    const draft = actionDrafts[complaintId];
    if (!draft) {
      return;
    }

    try {
      setSavingComplaintId(complaintId);
      const updated = await updateComplaintStatus(complaintId, {
        status: draft.status,
        notes: draft.notes,
      });
      setComplaints((prev) => prev.map((complaint) => (
        complaint.id === complaintId ? updated : complaint
      )));
      setActionDrafts((prev) => ({
        ...prev,
        [complaintId]: {
          status: updated.status || 'open',
          notes: '',
        },
      }));
      setMessage('Complaint updated.');
    } catch (error) {
      setMessage(error.message || 'Unable to update complaint.');
    } finally {
      setSavingComplaintId(null);
    }
  }

  if (loading) {
    return <LoadingPanel label="Loading complaints" />;
  }

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
        <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-[#E30613]">Complaints</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-950">Complaint overview</h1>
      </section>

      {message ? (
        <div className="rounded-lg border border-red-200 bg-white px-4 py-3 text-sm font-medium text-[#E30613]">
          {message}
        </div>
      ) : null}

      <section className="grid gap-4 rounded-[1.5rem] border border-slate-200 bg-white p-4 shadow-sm md:grid-cols-2 xl:grid-cols-[minmax(0,1.2fr)_220px_220px_minmax(0,1fr)_minmax(0,1fr)]">
        <label className="relative">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="w-full rounded-2xl border border-slate-200 bg-white py-3 pl-11 pr-4 text-sm outline-none transition focus:border-[#E30613]"
            placeholder="Search by complaint, supplier, or tender"
          />
        </label>
        <label className="block">
          <select
            value={selectedTenderId}
            onChange={(event) => setSelectedTenderId(event.target.value)}
            className={FORM_CONTROL_CLASS}
          >
            <option value="all">All tenders</option>
            {tenders.map((tender) => (
              <option key={tender.id} value={tender.id}>
                {tender.reference_number}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <select
            value={selectedStatus}
            onChange={(event) => setSelectedStatus(event.target.value)}
            className={FORM_CONTROL_CLASS}
          >
            {STATUS_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Created From</span>
          <input
            type="datetime-local"
            value={createdFrom}
            onChange={(event) => setCreatedFrom(event.target.value)}
            className={FORM_CONTROL_CLASS}
          />
        </label>
        <label className="block">
          <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Created To</span>
          <input
            type="datetime-local"
            value={createdTo}
            onChange={(event) => setCreatedTo(event.target.value)}
            className={FORM_CONTROL_CLASS}
          />
        </label>
      </section>

      {!isSupplier ? (
        <>
          <PaginationBar
            page={overviewPage}
            totalPages={overviewTotalPages}
            totalItems={complaintOverview.length}
            itemLabel={`report card${complaintOverview.length === 1 ? '' : 's'}`}
            pageSize={overviewPageSize}
            pageSizeOptions={[3, 6, 9, 12]}
            onPageSizeChange={setOverviewPageSize}
            onPrevious={() => setOverviewPage((prev) => Math.max(prev - 1, 1))}
            onNext={() => setOverviewPage((prev) => Math.min(prev + 1, overviewTotalPages))}
          />

          <section className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
            {paginatedOverview.length ? (
              paginatedOverview.map((row) => (
                <article key={row.tender} className="self-start rounded-lg border border-slate-200 bg-white p-5 shadow-sm transition hover:border-[#E30613]">
                  <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-slate-500">{row.tender_reference}</p>
                  <p className="mt-1 truncate text-base font-medium text-slate-950">{row.tender_title}</p>
                  <p className="mt-4 text-3xl font-semibold tracking-tight text-slate-950">{row.total}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <StatusBadge status="open" count={row.open} />
                    <StatusBadge status="reviewing" count={row.reviewing} />
                    <StatusBadge status="resolved" count={row.resolved} />
                  </div>
                </article>
              ))
            ) : (
              <p className="rounded-lg border border-dashed border-slate-200 bg-white px-4 py-10 text-center text-sm text-slate-500 md:col-span-2 xl:col-span-3">
                No complaints recorded.
              </p>
            )}
          </section>

          {reportsOnly ? (
            <section className="rounded-[1.5rem] border border-slate-200 bg-white px-5 py-4 text-sm text-slate-500 shadow-sm">
              Admin and super admin accounts are limited to complaint reports on this page. Operational complaint handling is available to other staff roles.
            </section>
          ) : null}
        </>
      ) : null}

      {isSupplier ? (
        <form onSubmit={handleCreateComplaint} className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-black tracking-tight">New complaint</h2>
          <div className="mt-5 grid gap-5 md:grid-cols-2">
            <label className="block">
              <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Tender</span>
              <select
                value={form.tender}
                onChange={(event) => setForm((prev) => ({ ...prev, tender: event.target.value }))}
                className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 outline-none transition focus:border-red-600"
                required
              >
                <option value="">Select tender</option>
                {tenders.map((tender) => (
                  <option key={tender.id} value={tender.id}>
                    {tender.reference_number} · {tender.title}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Summary</span>
              <input
                value={form.summary}
                onChange={(event) => setForm((prev) => ({ ...prev, summary: event.target.value }))}
                className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 outline-none transition focus:border-red-600"
                required
              />
            </label>
          </div>
          <label className="mt-5 block">
            <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Details</span>
            <textarea
              rows="5"
              value={form.details}
              onChange={(event) => setForm((prev) => ({ ...prev, details: event.target.value }))}
              className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 outline-none transition focus:border-red-600"
              required
            />
          </label>
          <button type="submit" className="mt-6 rounded-2xl bg-red-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-red-700">
            Submit Complaint
          </button>
        </form>
      ) : null}

      {(isSupplier || canResolveComplaints) ? (
        <>
          <PaginationBar
            page={complaintPage}
            totalPages={complaintTotalPages}
            totalItems={filteredComplaints.length}
            itemLabel={`complaint${filteredComplaints.length === 1 ? '' : 's'}`}
            pageSize={complaintPageSize}
            pageSizeOptions={[5, 10, 15]}
            onPageSizeChange={setComplaintPageSize}
            onPrevious={() => setComplaintPage((prev) => Math.max(prev - 1, 1))}
            onNext={() => setComplaintPage((prev) => Math.min(prev + 1, complaintTotalPages))}
          />

          <section className="space-y-5">
            {paginatedComplaints.length ? (
              paginatedComplaints.map((complaint) => {
                const draft = actionDrafts[complaint.id] || { status: complaint.status || 'open', notes: '' };
                return (
                  <article key={complaint.id} className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
                    <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                      <div>
                        <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">
                          {complaint.tender_reference}
                        </p>
                        <h2 className="mt-2 text-2xl font-black tracking-tight">{complaint.summary}</h2>
                        <p className="mt-2 text-sm text-slate-500">{complaint.tender_title}</p>
                      </div>
                      <StatusBadge status={complaint.status || 'open'} />
                    </div>

                    <div className="mt-6 rounded-[1.5rem] bg-slate-50 p-5">
                      <p className="text-sm leading-7 text-slate-700">{complaint.details}</p>
                    </div>

                    <div className="mt-6 flex flex-col gap-3 text-sm text-slate-500 md:flex-row md:items-center md:justify-between">
                      <div className="flex items-center gap-3">
                        <AlertTriangle size={16} className="text-red-600" />
                        <span>{complaint.supplier_name} · {complaint.supplier_email}</span>
                      </div>
                      <div className="flex items-center gap-3">
                        <Scale size={16} className="text-red-600" />
                        <span>{formatDate(complaint.created_at)}</span>
                      </div>
                    </div>

                    {complaint.resolution_logs?.length ? (
                      <div className="mt-6 rounded-[1.5rem] border border-slate-200 bg-white p-4">
                        <div className="flex items-center gap-2 text-sm font-bold text-slate-700">
                          <ClipboardList size={16} className="text-red-600" />
                          Resolution history
                        </div>
                        <div className="mt-4 space-y-3">
                          {complaint.resolution_logs.map((log) => (
                            <div key={log.id} className="rounded-2xl bg-slate-50 px-4 py-3">
                              <div className="flex flex-wrap items-center justify-between gap-3">
                                <p className="text-sm font-semibold text-slate-800">
                                  {log.old_status?.replace(/_/g, ' ')} to {log.new_status?.replace(/_/g, ' ')}
                                </p>
                                <p className="text-xs font-medium uppercase tracking-[0.2em] text-slate-400">
                                  {formatDate(log.created_at)}
                                </p>
                              </div>
                              <p className="mt-2 text-sm text-slate-600">
                                {log.notes || 'No notes were recorded for this update.'}
                              </p>
                              {log.updated_by_name ? (
                                <p className="mt-2 text-xs font-medium uppercase tracking-[0.18em] text-slate-400">
                                  Updated by {log.updated_by_name}
                                </p>
                              ) : null}
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : null}

                    {canResolveComplaints ? (
                      <div className="mt-6 rounded-[1.5rem] border border-slate-200 bg-slate-50 p-5">
                        <div className="grid gap-4 md:grid-cols-[220px_minmax(0,1fr)_auto] md:items-end">
                          <label className="block">
                            <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Status</span>
                            <select
                              value={draft.status}
                              onChange={(event) =>
                                setActionDrafts((prev) => ({
                                  ...prev,
                                  [complaint.id]: {
                                    ...(prev[complaint.id] || {}),
                                    status: event.target.value,
                                  },
                                }))
                              }
                              className={FORM_CONTROL_CLASS}
                            >
                              {STATUS_OPTIONS.filter((option) => option.value !== 'all').map((option) => (
                                <option key={option.value} value={option.value}>
                                  {option.label}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="block">
                            <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Resolution Notes</span>
                            <textarea
                              rows="3"
                              value={draft.notes}
                              onChange={(event) =>
                                setActionDrafts((prev) => ({
                                  ...prev,
                                  [complaint.id]: {
                                    ...(prev[complaint.id] || {}),
                                    notes: event.target.value,
                                  },
                                }))
                              }
                              className={FORM_TEXTAREA_CLASS}
                              placeholder="Add the action taken to resolve this complaint"
                            />
                          </label>
                          <button
                            type="button"
                            disabled={savingComplaintId === complaint.id}
                            onClick={() => handleComplaintAction(complaint.id)}
                            className="rounded-2xl bg-red-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-red-700 disabled:opacity-60"
                          >
                            {savingComplaintId === complaint.id ? 'Saving...' : 'Save Action'}
                          </button>
                        </div>
                      </div>
                    ) : null}
                  </article>
                );
              })
            ) : (
              <div className="rounded-[2rem] border border-dashed border-slate-200 bg-white px-6 py-16 text-center text-slate-400">
                No complaints found for the selected filter.
              </div>
            )}
          </section>
        </>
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

function StatusBadge({ status, count = null }) {
  const classes = status === 'resolved'
    ? 'border-slate-900 bg-slate-900 text-white'
    : status === 'reviewing'
      ? 'border-amber-200 bg-amber-50 text-amber-700'
      : 'border-slate-200 bg-slate-50 text-slate-700';
  return (
    <span className={`inline-flex rounded-full border px-3 py-1 text-[11px] font-medium uppercase tracking-[0.16em] ${classes}`}>
      {status}
      {count !== null ? ` ${count}` : ''}
    </span>
  );
}
