import { useEffect, useState } from 'react';
import { Users } from 'lucide-react';
import { fetchSupplierPerformance } from '../api';

export default function SupplierPerformancePage() {
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [rows, setRows] = useState([]);

  useEffect(() => {
    let active = true;
    async function loadPerformance() {
      setLoading(true);
      setMessage('');
      try {
        const payload = await fetchSupplierPerformance();
        if (active) {
          setRows(payload || []);
        }
      } catch (error) {
        if (active) {
          setMessage(error.message || 'Unable to load suppliers.');
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }
    loadPerformance();
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return <LoadingPanel label="Loading suppliers" />;
  }

  return (
    <div className="space-y-6">
      <section className="flex items-center justify-between rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-[#E30613]">Suppliers</p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-950">Supplier performance</h1>
        </div>
        <Users className="text-[#E30613]" size={22} />
      </section>

      {message ? (
        <div className="rounded-lg border border-red-200 bg-white px-4 py-3 text-sm font-medium text-[#E30613]">
          {message}
        </div>
      ) : null}

      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {rows.length ? (
          rows.map((supplier) => (
            <article key={`${supplier.supplier}-${supplier.company_name}`} className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm transition hover:border-[#E30613]">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-base font-medium text-slate-950">{supplier.company_name || supplier.supplier}</p>
                  <p className="mt-1 truncate text-sm text-slate-500">{supplier.supplier}</p>
                </div>
                <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[10px] font-medium uppercase tracking-[0.16em] text-slate-700">
                  {supplier.win_rate}% wins
                </span>
              </div>
              <div className="mt-4 grid grid-cols-3 gap-3">
                <Metric label="Bids" value={supplier.total_bids} />
                <Metric label="Wins" value={supplier.wins} />
                <Metric label="Score" value={supplier.average_weighted_score} />
              </div>
            </article>
          ))
        ) : (
          <p className="rounded-lg border border-dashed border-slate-200 bg-white px-4 py-10 text-center text-sm text-slate-500 md:col-span-2 xl:col-span-3">
            No supplier activity.
          </p>
        )}
      </section>
    </div>
  );
}

function Metric({ label, value }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-3 text-center">
      <p className="text-[10px] font-medium uppercase tracking-[0.16em] text-slate-500">{label}</p>
      <p className="mt-1 text-lg font-semibold text-slate-950">{value || 0}</p>
    </div>
  );
}

function LoadingPanel({ label }) {
  return (
    <div className="flex min-h-[50vh] items-center justify-center">
      <div className="text-center">
        <div className="mx-auto mb-4 h-12 w-12 animate-spin rounded-full border-4 border-[#E30613] border-t-transparent" />
        <p className="text-sm font-semibold uppercase tracking-[0.24em] text-slate-500">{label}</p>
      </div>
    </div>
  );
}
