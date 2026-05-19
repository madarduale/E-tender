import { useEffect, useState } from 'react';
import { CalendarClock, ClipboardList, FileText, Globe2 } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { fetchPublicTenderDetail } from '../api';
import { formatDate, formatTenderLocationLabel, formatTenderScopeLabel } from '../utils';

export default function TransparencyTenderDetailPage() {
  const { slug } = useParams();
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [tender, setTender] = useState(null);

  useEffect(() => {
    async function loadTender() {
      setLoading(true);
      setMessage('');

      try {
        const payload = await fetchPublicTenderDetail(slug);
        setTender(payload);
      } catch (error) {
        setMessage(error.message || 'Unable to load tender detail.');
      } finally {
        setLoading(false);
      }
    }

    loadTender();
  }, [slug]);

  if (loading) {
    return <LoadingPanel label="Loading public tender detail" />;
  }

  if (!tender) {
    return (
      <div className="rounded-[2rem] border border-dashed border-slate-200 bg-white px-6 py-16 text-center text-slate-400">
        {message || 'Tender not found.'}
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <Link to="/transparency" className="inline-flex items-center gap-2 text-sm font-bold text-red-600 hover:underline">
        Back to public tenders
      </Link>

      <section className="rounded-[2rem] bg-white p-8 shadow-sm">
        <p className="text-[11px] font-bold uppercase tracking-[0.3em] text-red-600">{tender.reference_number}</p>
        <h1 className="mt-3 text-4xl font-black tracking-tight">{tender.title}</h1>
        <p className="mt-3 text-slate-500">
          {tender.sponsoring_department} · {formatTenderScopeLabel(tender)}
        </p>
        <p className="mt-2 text-slate-500">{formatTenderLocationLabel(tender)}</p>
        <p className="mt-5 max-w-3xl text-slate-700 leading-7">{tender.description}</p>
      </section>

      <div className="grid gap-8 xl:grid-cols-[1.15fr_0.85fr]">
        <section className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center gap-3">
            <FileText className="text-red-600" size={20} />
            <h2 className="text-lg font-black tracking-tight">Published documents</h2>
          </div>
          <div className="mt-5 space-y-3">
            {tender.documents?.length ? (
              tender.documents.map((document) => (
                <a
                  key={document.id}
                  href={document.file_url}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center justify-between rounded-[1.5rem] border border-slate-200 p-4 transition hover:border-red-200"
                >
                  <div>
                    <p className="font-bold text-slate-900">{document.file_name}</p>
                    <p className="text-sm text-slate-500">{document.document_kind}</p>
                  </div>
                  <span className="text-sm font-medium text-red-600">Open</span>
                </a>
              ))
            ) : (
              <p className="rounded-[1.5rem] border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-400">
                No published documents.
              </p>
            )}
          </div>
        </section>

        <aside className="space-y-6">
          {(tender.lots_enabled || tender.use_lots) ? (
            <section className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
              <div className="flex items-center gap-3">
                <ClipboardList className="text-red-600" size={20} />
                <h2 className="text-lg font-black tracking-tight">Tender lots</h2>
              </div>
              <div className="mt-5 space-y-3">
                {tender.lots?.length ? (
                  tender.lots.map((lot) => (
                    <div key={lot.id} className="rounded-[1.5rem] border border-slate-200 p-4">
                      <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">{lot.lot_number}</p>
                      <p className="mt-1 font-black text-slate-900">{lot.title}</p>
                      <p className="mt-2 text-sm text-slate-500">{lot.description || 'No description provided.'}</p>
                    </div>
                  ))
                ) : (
                  <p className="rounded-[1.5rem] border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-400">
                    This tender accepts lot-based bidding, but no lots have been published yet.
                  </p>
                )}
              </div>
            </section>
          ) : null}

          <section className="rounded-[2rem] bg-slate-900 p-6 text-white shadow-xl">
            <div className="flex items-center gap-3">
              <CalendarClock className="text-red-300" size={20} />
              <h2 className="text-lg font-black tracking-tight">Timeline</h2>
            </div>
            <div className="mt-5 space-y-4">
              <Detail label="Opening" value={formatDate(tender.opening_at)} />
              <Detail label="Closing" value={formatDate(tender.closing_at)} />
              <Detail label="Currency" value={tender.currency_code} />
            </div>
            <Link
              to={`/supplier/portal/${tender.public_slug}`}
              className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-red-600 px-5 py-4 text-sm font-bold text-white transition hover:bg-red-700"
            >
              <Globe2 size={18} />
              Open Supplier Portal
            </Link>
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

function Detail({ label, value }) {
  return (
    <div className="rounded-[1.5rem] bg-white/10 p-4">
      <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-slate-300">{label}</p>
      <p className="mt-2 text-sm font-medium text-white">{value || 'Not available'}</p>
    </div>
  );
}
