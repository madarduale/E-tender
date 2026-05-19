import { useEffect, useState } from 'react';
import { CheckCircle2, FileText } from 'lucide-react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { fetchBidDetail } from '../api';
import { formatDate } from '../utils';

export default function SubmissionConfirmationPage() {
  const { bidId } = useParams();
  const location = useLocation();
  const [payload, setPayload] = useState(location.state ? { bid: location.state.bid, tender: location.state.tender } : null);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (payload) {
      return;
    }

    async function loadBid() {
      try {
        const response = await fetchBidDetail(bidId);
        setPayload(response);
      } catch (error) {
        setMessage(error.message || 'Unable to load submission confirmation.');
      }
    }

    loadBid();
  }, [bidId, payload]);

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <section className="rounded-[2rem] bg-white p-8 text-center shadow-sm">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
          <CheckCircle2 size={30} />
        </div>
        <h1 className="mt-5 text-4xl font-black tracking-tight">Bid submitted successfully</h1>
        <p className="mt-3 text-slate-500">Your submission is now recorded in the backend and can be tracked with the reference below.</p>
      </section>

      {message ? (
        <div className="rounded-2xl border border-red-100 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
          {message}
        </div>
      ) : null}

      {payload ? (
        <div className="grid gap-8 xl:grid-cols-[1fr_0.9fr]">
          <section className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-black tracking-tight">Submission summary</h2>
            <div className="mt-5 grid gap-5 md:grid-cols-2">
              <Detail label="Tender" value={payload.tender?.title} />
              <Detail label="Tender Reference" value={payload.tender?.reference_number} />
              <Detail label="Bid Reference" value={payload.bid?.bid_reference} />
              <Detail label="Submitted At" value={formatDate(payload.bid?.submitted_at)} />
            </div>

            <h3 className="mt-8 text-lg font-black tracking-tight">Received documents</h3>
            <div className="mt-4 space-y-3">
              {payload.bid?.documents?.length ? (
                payload.bid.documents.map((document) => (
                  <div key={document.id} className="flex items-center gap-3 rounded-[1.5rem] bg-slate-50 p-4">
                    <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-red-50 text-red-600">
                      <FileText size={20} />
                    </div>
                    <div>
                      <p className="font-bold text-slate-900">{document.file_name}</p>
                      <p className="text-sm text-slate-500">{document.document_type}</p>
                    </div>
                  </div>
                ))
              ) : (
                <p className="rounded-[1.5rem] border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-400">
                  No documents listed.
                </p>
              )}
            </div>
          </section>

          <aside className="space-y-4">
            <Link
              to="/supplier"
              className="block rounded-2xl bg-slate-900 px-5 py-4 text-center text-sm font-bold text-white transition hover:bg-black"
            >
              Return to Supplier Dashboard
            </Link>
            <Link
              to="/transparency"
              className="block rounded-2xl border border-slate-200 px-5 py-4 text-center text-sm font-bold text-slate-700 transition hover:border-red-200 hover:text-red-600"
            >
              Browse More Tenders
            </Link>
          </aside>
        </div>
      ) : (
        <div className="rounded-[2rem] border border-dashed border-slate-200 bg-white px-6 py-16 text-center text-slate-400">
          Loading submission confirmation...
        </div>
      )}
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
