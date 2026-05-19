import { useEffect, useState } from 'react';
import { fetchAuditLogs } from '../api';
import { formatDate } from '../utils';
import { FORM_CONTROL_CLASS } from '../ui';

const INITIAL_FILTERS = {
  query: '',
  action: '',
  object_type: '',
  user: '',
  tender_id: '',
  date_from: '',
  date_to: '',
  page: 1,
  page_size: 20,
};

export default function AuditLogsPage() {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [message, setMessage] = useState('');
  const [filters, setFilters] = useState(INITIAL_FILTERS);
  const [draftFilters, setDraftFilters] = useState(INITIAL_FILTERS);
  const [logs, setLogs] = useState([]);
  const [meta, setMeta] = useState({
    count: 0,
    page: 1,
    page_size: 20,
    total_pages: 1,
    available_actions: [],
    available_object_types: [],
  });

  useEffect(() => {
    async function loadLogs() {
      if (loading) {
        setLoading(true);
      } else {
        setRefreshing(true);
      }
      setMessage('');

      try {
        const payload = await fetchAuditLogs(filters);
        setLogs(payload?.results || []);
        setMeta({
          count: payload?.count || 0,
          page: payload?.page || 1,
          page_size: payload?.page_size || filters.page_size,
          total_pages: payload?.total_pages || 1,
          available_actions: payload?.available_actions || [],
          available_object_types: payload?.available_object_types || [],
        });
      } catch (error) {
        setMessage(error.message || 'Unable to load audit logs.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    }

    loadLogs();
  }, [filters]);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      setFilters((prev) => ({
        ...prev,
        query: draftFilters.query,
        user: draftFilters.user,
        tender_id: draftFilters.tender_id,
        date_from: draftFilters.date_from,
        date_to: draftFilters.date_to,
        page: 1,
      }));
    }, 450);

    return () => window.clearTimeout(timeoutId);
  }, [draftFilters.query, draftFilters.user, draftFilters.tender_id, draftFilters.date_from, draftFilters.date_to]);

  function updateImmediateFilter(field, value) {
    setDraftFilters((prev) => ({
      ...prev,
      [field]: value,
      page: 1,
    }));
    setFilters((prev) => ({
      ...prev,
      [field]: value,
      page: 1,
    }));
  }

  function updateDraftFilter(field, value) {
    setDraftFilters((prev) => ({
      ...prev,
      [field]: value,
      page: 1,
    }));
  }

  if (loading) {
    return <LoadingPanel label="Loading audit logs" />;
  }

  return (
    <div className="space-y-8">
      <section className="rounded-[2rem] bg-white p-8 shadow-sm">
        <p className="text-[11px] font-bold uppercase tracking-[0.3em] text-red-600">Audit Trail</p>
        <h1 className="mt-3 text-4xl font-black tracking-tight">System activity logs</h1>
        <p className="mt-3 text-slate-500">Filter by action, object type, user, and time range without scrolling through the full ledger.</p>
      </section>

      {message ? (
        <div className="rounded-2xl border border-red-100 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
          {message}
        </div>
      ) : null}

      <section className="grid gap-4 rounded-[2rem] border border-slate-200 bg-white p-5 shadow-sm md:grid-cols-2 xl:grid-cols-3">
        <label className="block xl:col-span-3">
          <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Search</span>
          <input
            value={draftFilters.query}
            onChange={(event) => updateDraftFilter('query', event.target.value)}
            className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 outline-none transition focus:border-red-600"
            placeholder="Action, object id, or user"
          />
        </label>

        <FilterField label="Action">
          <select
            value={draftFilters.action}
            onChange={(event) => updateImmediateFilter('action', event.target.value)}
            className={FORM_CONTROL_CLASS}
          >
            <option value="">All actions</option>
            {meta.available_actions.map((action) => (
              <option key={action} value={action}>
                {action.replace(/_/g, ' ')}
              </option>
            ))}
          </select>
        </FilterField>

        <FilterField label="Object Type">
          <select
            value={draftFilters.object_type}
            onChange={(event) => updateImmediateFilter('object_type', event.target.value)}
            className={FORM_CONTROL_CLASS}
          >
            <option value="">All objects</option>
            {meta.available_object_types.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
        </FilterField>

        <FilterField label="User">
          <input
            value={draftFilters.user}
            onChange={(event) => updateDraftFilter('user', event.target.value)}
            className={FORM_CONTROL_CLASS}
            placeholder="Email or username"
          />
        </FilterField>

        <FilterField label="Tender ID">
          <input
            value={draftFilters.tender_id}
            onChange={(event) => updateDraftFilter('tender_id', event.target.value)}
            className={FORM_CONTROL_CLASS}
            placeholder="Filter a tender"
          />
        </FilterField>

        <FilterField label="From">
          <input
            type="datetime-local"
            value={draftFilters.date_from}
            onChange={(event) => updateDraftFilter('date_from', event.target.value)}
            className={FORM_CONTROL_CLASS}
          />
        </FilterField>

        <FilterField label="To">
          <input
            type="datetime-local"
            value={draftFilters.date_to}
            onChange={(event) => updateDraftFilter('date_to', event.target.value)}
            className={FORM_CONTROL_CLASS}
          />
        </FilterField>

        <FilterField label="Rows Per Page">
          <select
            value={draftFilters.page_size}
            onChange={(event) => updateImmediateFilter('page_size', Number(event.target.value))}
            className={FORM_CONTROL_CLASS}
          >
            <option value={10}>10 rows</option>
            <option value={20}>20 rows</option>
            <option value={50}>50 rows</option>
            <option value={100}>100 rows</option>
          </select>
        </FilterField>
      </section>

      <section className="flex flex-col gap-3 rounded-[2rem] border border-slate-200 bg-white px-5 py-4 text-sm text-slate-500 shadow-sm md:flex-row md:items-center md:justify-between">
        <p>
          Showing page {meta.page} of {meta.total_pages} with {meta.count} matching log{meta.count === 1 ? '' : 's'}.
        </p>
        <div className="flex gap-3">
          {refreshing ? <span className="self-center text-xs font-bold uppercase tracking-[0.2em] text-slate-400">Refreshing</span> : null}
          <button
            type="button"
            onClick={() => {
              setDraftFilters(INITIAL_FILTERS);
              setFilters(INITIAL_FILTERS);
            }}
            className="rounded-2xl border border-slate-200 px-4 py-2 font-bold text-slate-600 transition hover:border-red-200 hover:text-red-600"
          >
            Reset Filters
          </button>
          <button
            type="button"
            disabled={meta.page <= 1}
            onClick={() => setFilters((prev) => ({ ...prev, page: Math.max(prev.page - 1, 1) }))}
            className="rounded-2xl border border-slate-200 px-4 py-2 font-bold text-slate-600 transition hover:border-red-200 hover:text-red-600 disabled:opacity-50"
          >
            Previous
          </button>
          <button
            type="button"
            disabled={meta.page >= meta.total_pages}
            onClick={() => setFilters((prev) => ({ ...prev, page: prev.page + 1 }))}
            className="rounded-2xl border border-slate-200 px-4 py-2 font-bold text-slate-600 transition hover:border-red-200 hover:text-red-600 disabled:opacity-50"
          >
            Next
          </button>
        </div>
      </section>

      <section className="overflow-hidden rounded-[2rem] border border-slate-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px] text-left">
            <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">
              <tr>
                <th className="px-6 py-4">Action</th>
                <th className="px-6 py-4">User</th>
                <th className="px-6 py-4">Object</th>
                <th className="px-6 py-4">Metadata</th>
                <th className="px-6 py-4">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {logs.length ? (
                logs.map((log) => (
                  <tr key={log.id}>
                    <td className="px-6 py-5 font-medium text-slate-700">{log.action?.replace(/_/g, ' ')}</td>
                    <td className="px-6 py-5 text-sm text-slate-500">{log.user_name || 'System'}</td>
                    <td className="px-6 py-5 text-sm text-slate-500">
                      {log.object_type} · {log.object_id}
                    </td>
                    <td className="px-6 py-5 text-xs text-slate-400">
                      <MetadataList metadata={log.metadata} />
                    </td>
                    <td className="px-6 py-5 text-sm text-slate-500">{formatDate(log.created_at)}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan="5" className="px-6 py-16 text-center text-slate-400">
                    No logs match the current filters.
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

function FilterField({ label, children }) {
  return (
    <label className="block">
      <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">{label}</span>
      {children}
    </label>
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

function MetadataList({ metadata }) {
  const entries = Object.entries(metadata || {}).filter(([, value]) => value !== null && value !== undefined && value !== '');

  if (!entries.length) {
    return <span className="text-slate-400">No extra details</span>;
  }

  return (
    <div className="flex flex-wrap gap-2">
      {entries.map(([key, value]) => (
        <div key={key} className="rounded-xl bg-slate-50 px-3 py-2 text-left">
          <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400">
            {formatMetadataLabel(key)}
          </p>
          <p className="mt-1 text-xs font-medium text-slate-600">{formatMetadataValue(value)}</p>
        </div>
      ))}
    </div>
  );
}

function formatMetadataLabel(key) {
  return key.replace(/_/g, ' ');
}

function formatMetadataValue(value) {
  if (Array.isArray(value)) {
    return value.join(', ');
  }
  if (typeof value === 'object') {
    return Object.entries(value)
      .map(([nestedKey, nestedValue]) => `${formatMetadataLabel(nestedKey)}: ${nestedValue}`)
      .join(' | ');
  }
  return String(value);
}
