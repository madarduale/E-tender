import { useEffect, useMemo, useState } from 'react';
import { FileUp, LockKeyhole, MessageSquare, Send, ShieldCheck } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { createClarification, fetchClarifications, fetchPublicTenderDetail, submitPublicBid } from '../api';
import { BID_REQUIREMENTS } from '../data';
import { formatDate, summarizeFileSize } from '../utils';
import { FORM_CONTROL_CLASS, FORM_TEXTAREA_CLASS } from '../ui';

function normalizeRequirements(requirements) {
  if (Array.isArray(requirements) && requirements.length) {
    return requirements.map((item) => ({
      id: item.id,
      title: item.title || item.name,
      description: item.description || '',
      required: Boolean(item.required),
      file: null,
    }));
  }
  return BID_REQUIREMENTS.map((item) => ({ ...item, file: null }));
}

export default function SupplierPortalPage({ currentUser }) {
  const { slug } = useParams();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [tender, setTender] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [askingQuestion, setAskingQuestion] = useState(false);
  const [form, setForm] = useState({
    company_name: currentUser?.company_name || currentUser?.full_name || '',
    contact_email: currentUser?.email || '',
    contact_phone: currentUser?.phone || '',
    lots: [],
  });
  const [documents, setDocuments] = useState(() => normalizeRequirements([]));
  const [clarifications, setClarifications] = useState([]);
  const [clarificationForm, setClarificationForm] = useState({
    question: '',
    is_public: true,
  });

  useEffect(() => {
    async function loadTender() {
      setLoading(true);
      setMessage('');

      try {
        const payload = await fetchPublicTenderDetail(slug);
        setTender(payload);
        setDocuments(normalizeRequirements(
          payload?.document_requirements?.length ? payload.document_requirements : payload?.submission_requirements,
        ));
        const clarificationPayload = await fetchClarifications(payload.id);
        setClarifications(clarificationPayload || []);
      } catch (error) {
        setMessage(error.message || 'Unable to load supplier portal.');
      } finally {
        setLoading(false);
      }
    }

    loadTender();
  }, [slug]);

  const completedRequired = useMemo(() => {
    return documents.filter((item) => item.required && item.file).length;
  }, [documents]);

  const lotsEnabled = Boolean(tender?.lots_enabled || tender?.use_lots);
  const openLots = useMemo(() => {
    return (tender?.lots || []).filter((lot) => lot.status === 'open');
  }, [tender]);
  const appliedLotIds = useMemo(() => {
    return new Set((tender?.applied_lot_ids || []).map((lotId) => String(lotId)));
  }, [tender]);
  const selectedLotIds = form.lots || [];

  const totalRequired = useMemo(() => {
    return documents.filter((item) => item.required).length;
  }, [documents]);
  const supplierKind = currentUser?.supplier_kind || 'company';
  const supplierNameLabel = supplierKind === 'individual' ? 'Full Name' : 'Company Name';
  const tenderApplicationBlockReason = tender?.has_applied && !lotsEnabled
    ? 'You have already applied to this tender.'
    : tender?.apply_block_reason || '';
  const canSubmitTender = Boolean(
    tender?.submission_open
    && completedRequired >= totalRequired
    && (!lotsEnabled || selectedLotIds.length)
    && !tenderApplicationBlockReason,
  );

  function updateFile(documentId, file) {
    setDocuments((prev) =>
      prev.map((item) => (item.id === documentId ? { ...item, file } : item)),
    );
  }

  async function refreshClarifications(tenderId) {
    const payload = await fetchClarifications(tenderId);
    setClarifications(payload || []);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setSubmitting(true);
    setMessage('');

    try {
      const formData = new FormData();
      formData.append('company_name', form.company_name);
      formData.append('contact_email', form.contact_email);
      formData.append('contact_phone', form.contact_phone);
      if (lotsEnabled && selectedLotIds.length) {
        formData.append('lots', JSON.stringify(selectedLotIds));
      }

      const documentMeta = [];
      documents.forEach((item) => {
        if (item.file) {
          formData.append('documents', item.file);
          documentMeta.push({
            title: item.title,
            document_type: item.id,
          });
        }
      });
      formData.append('documents_meta', JSON.stringify(documentMeta));

      const bid = await submitPublicBid(slug, formData);
      navigate(`/submissions/${bid.id}/confirmation`, {
        state: {
          bid,
          tender,
        },
      });
    } catch (error) {
      setMessage(error.message || 'Unable to submit bid.');
    } finally {
      setSubmitting(false);
    }
  }

  function toggleLot(lotId) {
    const normalizedId = String(lotId);
    if (appliedLotIds.has(normalizedId)) {
      return;
    }
    setForm((prev) => {
      const currentLots = prev.lots || [];
      return {
        ...prev,
        lots: currentLots.includes(normalizedId)
          ? currentLots.filter((item) => item !== normalizedId)
          : [...currentLots, normalizedId],
      };
    });
  }

  async function handleCreateClarification(event) {
    event.preventDefault();
    if (!tender) {
      return;
    }

    setAskingQuestion(true);
    setMessage('');
    try {
      await createClarification({
        tender: tender.id,
        question: clarificationForm.question,
        is_public: clarificationForm.is_public,
      });
      setClarificationForm({
        question: '',
        is_public: true,
      });
      await refreshClarifications(tender.id);
      setMessage('Clarification sent to the tender team.');
    } catch (error) {
      setMessage(error.message || 'Unable to send clarification.');
    } finally {
      setAskingQuestion(false);
    }
  }

  if (loading) {
    return <LoadingPanel label="Loading supplier portal" />;
  }

  if (!tender) {
    return (
      <div className="rounded-[2rem] border border-dashed border-slate-200 bg-white px-6 py-16 text-center text-slate-400">
        {message || 'Tender not available.'}
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <section className="rounded-[2rem] bg-slate-900 px-8 py-10 text-white shadow-xl">
        <div className="flex items-center gap-3 text-red-300">
          <ShieldCheck size={18} />
          <p className="text-[11px] font-bold uppercase tracking-[0.3em]">Secure Submission Channel</p>
        </div>
        <h1 className="mt-4 text-4xl font-black tracking-tight">{tender.title}</h1>
        <p className="mt-3 max-w-2xl text-slate-300">{tender.description}</p>
        <div className="mt-5 flex flex-wrap gap-4 text-sm text-slate-300">
          <span>{tender.reference_number}</span>
          <span>Closes {formatDate(tender.closing_at)}</span>
          {tender.has_applied ? (
            <span className="rounded-full bg-emerald-500/20 px-3 py-1 text-emerald-200">Applied</span>
          ) : null}
        </div>
      </section>

      {message ? (
        <div className="rounded-2xl border border-red-100 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
          {message}
        </div>
      ) : null}
      {tenderApplicationBlockReason ? (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-800">
          {tenderApplicationBlockReason}
        </div>
      ) : null}

      <div className="grid gap-8 xl:grid-cols-[1.1fr_0.9fr]">
        <section className="space-y-6">
          <form id="supplier-bid-submission-form" onSubmit={handleSubmit} className="space-y-6">
            <article className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
              <h2 className="text-lg font-black tracking-tight">Supplier details</h2>
              <div className="mt-5 grid gap-5 md:grid-cols-2">
                <Field label={supplierNameLabel}>
                  <input
                    required
                    value={form.company_name}
                    onChange={(event) => setForm((prev) => ({ ...prev, company_name: event.target.value }))}
                    className={FORM_CONTROL_CLASS}
                  />
                </Field>
                <Field label="Contact Email">
                  <input
                    required
                    type="email"
                    value={form.contact_email}
                    onChange={(event) => setForm((prev) => ({ ...prev, contact_email: event.target.value }))}
                    className={FORM_CONTROL_CLASS}
                  />
                </Field>
                <Field label="Contact Phone">
                  <input
                    value={form.contact_phone}
                    onChange={(event) => setForm((prev) => ({ ...prev, contact_phone: event.target.value }))}
                    className={FORM_CONTROL_CLASS}
                  />
                </Field>
                {lotsEnabled ? (
                  <Field label="Tender Lots">
                    <div className={`${FORM_CONTROL_CLASS} bg-white text-sm text-slate-700`}>
                      {selectedLotIds.length ? `${selectedLotIds.length} lot${selectedLotIds.length === 1 ? '' : 's'} selected` : 'Select one or more lots below'}
                    </div>
                  </Field>
                ) : null}
              </div>
            </article>

            {lotsEnabled ? (
              <article className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
                <h2 className="text-lg font-black tracking-tight">Available lots</h2>
                <div className="mt-5 space-y-3">
                  {openLots.length ? (
                    openLots.map((lot) => {
                      const lotId = String(lot.id);
                      const alreadyApplied = appliedLotIds.has(lotId);
                      const selected = selectedLotIds.includes(lotId);
                      return (
                      <button
                        key={lot.id}
                        type="button"
                        disabled={alreadyApplied}
                        onClick={() => toggleLot(lot.id)}
                        className={`w-full rounded-[1.5rem] border p-4 text-left transition ${
                          selected
                            ? 'border-[#E30613] bg-red-50'
                            : alreadyApplied
                              ? 'border-slate-200 bg-slate-50 opacity-70'
                              : 'border-slate-200 hover:border-red-200'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-4">
                          <div>
                            <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">{lot.lot_number}</p>
                            <p className="mt-1 text-lg font-black text-slate-900">{lot.title}</p>
                            <p className="mt-2 text-sm text-slate-500">{lot.description || 'No description provided.'}</p>
                          </div>
                          <p className="text-sm font-semibold text-slate-600">
                            {alreadyApplied ? 'Submitted' : selected ? 'Selected' : lot.status?.replace(/_/g, ' ')}
                          </p>
                        </div>
                      </button>
                      );
                    })
                  ) : (
                    <p className="text-sm text-slate-500">No open lots are available for submission right now.</p>
                  )}
                </div>
              </article>
            ) : null}

            <article className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
              <h2 className="text-lg font-black tracking-tight">Tender documents</h2>
              <div className="mt-5 space-y-3">
                {(tender.documents || []).length ? (
                  tender.documents.map((document) => (
                    <a
                      key={document.id}
                      href={document.file_url}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-between rounded-[1.5rem] border border-slate-200 px-4 py-4 transition hover:border-red-200"
                    >
                      <div>
                        <p className="font-bold text-slate-900">{document.label}</p>
                        <p className="mt-1 text-sm text-slate-500">{document.document_kind}</p>
                      </div>
                      <span className="text-sm font-bold text-red-600">Open</span>
                    </a>
                  ))
                ) : (
                  <p className="text-sm text-slate-500">No tender documents have been uploaded yet.</p>
                )}
              </div>
            </article>

            <article className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
              <h2 className="text-lg font-black tracking-tight">Bid documents</h2>
              <div className="mt-5 space-y-4">
                {documents.map((item) => (
                  <label
                    key={item.id}
                    className="flex cursor-pointer flex-col gap-4 rounded-[1.5rem] border border-slate-200 p-4 transition hover:border-red-200 md:flex-row md:items-center md:justify-between"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-bold text-slate-900">{item.title}</p>
                        {item.required ? (
                          <span className="rounded-full bg-red-100 px-2 py-1 text-[10px] font-bold uppercase tracking-[0.25em] text-red-600">
                            Required
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-2 text-sm text-slate-500">{item.description}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      {item.file ? (
                        <div className="text-right">
                          <p className="text-sm font-bold text-slate-700">{item.file.name}</p>
                          <p className="text-xs text-slate-400">{summarizeFileSize(item.file)}</p>
                        </div>
                      ) : null}
                      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 text-red-600">
                        <FileUp size={20} />
                      </div>
                    </div>
                    <input
                      type="file"
                      className="hidden"
                      onChange={(event) => updateFile(item.id, event.target.files?.[0] || null)}
                    />
                  </label>
                ))}
              </div>
            </article>
          </form>

          <article className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center gap-3">
              <MessageSquare size={18} className="text-red-600" />
              <h2 className="text-lg font-black tracking-tight">Clarifications</h2>
            </div>
            <p className="mt-3 text-sm text-slate-500">
              Ask the tender team questions here and review public answers or your own private threads.
            </p>

            <div className="mt-5 space-y-3">
              {clarifications.length ? (
                clarifications.map((clarification) => (
                  <div key={clarification.id} className="rounded-[1.5rem] border border-slate-200 p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded-full px-2 py-1 text-[10px] font-bold uppercase tracking-[0.25em] ${
                        clarification.is_public ? 'bg-red-100 text-red-600' : 'bg-slate-100 text-slate-600'
                      }`}>
                        {clarification.is_public ? 'Public' : 'Private'}
                      </span>
                      <span className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-400">
                        {formatDate(clarification.created_at)}
                      </span>
                    </div>
                    <p className="mt-3 font-bold text-slate-900">{clarification.question}</p>
                    {clarification.answer ? (
                      <div className="mt-4 rounded-[1.25rem] bg-slate-50 p-4">
                        <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-red-600">Answer</p>
                        <p className="mt-2 text-sm text-slate-700">{clarification.answer}</p>
                      </div>
                    ) : (
                      <p className="mt-3 text-sm text-amber-700">Waiting for an answer from the tender team.</p>
                    )}
                  </div>
                ))
              ) : (
                <p className="rounded-[1.5rem] border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-400">
                  No clarification threads yet for this tender.
                </p>
              )}
            </div>

            <form onSubmit={handleCreateClarification} className="mt-6 space-y-4 rounded-[1.5rem] bg-slate-50 p-4">
              <label className="block">
                <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Your Question</span>
                <textarea
                  required
                  rows="4"
                  value={clarificationForm.question}
                  onChange={(event) => setClarificationForm((prev) => ({ ...prev, question: event.target.value }))}
                  className={FORM_TEXTAREA_CLASS}
                  placeholder="Ask the buyer or committee about this tender"
                />
              </label>
              <label className="inline-flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-4">
                <input
                  type="checkbox"
                  checked={clarificationForm.is_public}
                  onChange={(event) => setClarificationForm((prev) => ({ ...prev, is_public: event.target.checked }))}
                />
                <span className="text-sm font-medium text-slate-700">Share the answer with all suppliers</span>
              </label>
              <button
                type="submit"
                disabled={askingQuestion}
                className="rounded-2xl border border-slate-200 px-5 py-3 text-sm font-bold text-slate-700 transition hover:border-red-200 hover:text-red-600 disabled:opacity-50"
              >
                {askingQuestion ? 'Sending...' : 'Send Question'}
              </button>
            </form>
          </article>
        </section>

        <aside className="space-y-6">
          <section className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-black tracking-tight">Submission progress</h2>
            <div className="mt-5 rounded-[1.5rem] bg-slate-50 p-4">
              <div className="mb-3 flex items-center justify-between text-sm font-medium text-slate-600">
                <span>Required uploads</span>
                <span>{completedRequired}/{totalRequired}</span>
              </div>
              <div className="h-3 overflow-hidden rounded-full bg-slate-200">
                <div
                  className="h-full rounded-full bg-red-600 transition-all"
                  style={{ width: `${totalRequired ? (completedRequired / totalRequired) * 100 : 0}%` }}
                />
              </div>
            </div>

            {lotsEnabled ? (
              <div className="mt-4 rounded-[1.5rem] bg-slate-50 p-4 text-sm text-slate-600">
                Selected lots:{' '}
                <span className="font-bold text-slate-900">
                  {selectedLotIds.length
                    ? openLots
                        .filter((lot) => selectedLotIds.includes(String(lot.id)))
                        .map((lot) => lot.title)
                        .join(', ')
                    : 'Choose at least one lot before submitting'}
                </span>
              </div>
            ) : null}

            <button
              type="submit"
              form="supplier-bid-submission-form"
              disabled={submitting || !canSubmitTender}
              className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-red-600 px-5 py-4 text-sm font-bold text-white transition hover:bg-red-700 disabled:opacity-50"
            >
              <Send size={18} />
              {submitting ? 'Submitting...' : tender.has_applied && !lotsEnabled ? 'Applied' : 'Submit Bid'}
            </button>
            {!tender.submission_open ? (
              <p className="mt-3 text-sm text-red-600">This tender is no longer accepting submissions.</p>
            ) : null}
          </section>

          <section className="rounded-[2rem] bg-slate-900 p-6 text-white shadow-xl">
            <div className="flex items-center gap-3">
              <LockKeyhole className="text-red-300" size={18} />
              <p className="text-lg font-black tracking-tight">Security note</p>
            </div>
            <p className="mt-4 text-sm text-slate-300">
              Uploaded documents are submitted through the live backend and retained under the platform’s sealed bid rules.
            </p>
          </section>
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

function Field({ label, children }) {
  return (
    <label>
      <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">{label}</span>
      {children}
    </label>
  );
}
