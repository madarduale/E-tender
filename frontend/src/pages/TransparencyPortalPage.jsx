import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Award, Search } from 'lucide-react';
import { Link } from 'react-router-dom';
import { fetchPublicAwards, fetchPublicTenders } from '../api';
import PaginationBar from '../components/PaginationBar';
import { formatDate, formatTenderLocationLabel, formatTenderScopeLabel } from '../utils';

const STAFF_ROLES = ['super_admin', 'admin', 'source_leader', 'procurement_officer', 'committee_member'];

export default function TransparencyPortalPage({ currentUser }) {
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [tenders, setTenders] = useState([]);
  const [awards, setAwards] = useState([]);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(5);
  const staffView = STAFF_ROLES.includes(currentUser?.role);
  const supplierView = currentUser?.role === 'supplier';

  useEffect(() => {
    async function loadData() {
      setLoading(true);
      setMessage('');

      try {
        const [tenderPayload, awardPayload] = await Promise.all([
          fetchPublicTenders(),
          fetchPublicAwards(),
        ]);
        setTenders(tenderPayload || []);
        setAwards(awardPayload || []);
      } catch (error) {
        setMessage(error.message || 'Unable to load transparency data.');
      } finally {
        setLoading(false);
      }
    }

    loadData();
  }, []);

  const filteredTenders = useMemo(() => {
    if (!query.trim()) {
      return tenders;
    }

    const needle = query.toLowerCase();
    return tenders.filter(
      (tender) =>
        tender.title?.toLowerCase().includes(needle)
        || tender.reference_number?.toLowerCase().includes(needle)
        || tender.sponsoring_department?.toLowerCase().includes(needle),
    );
  }, [query, tenders]);

  useEffect(() => {
    setPage(1);
  }, [query, pageSize]);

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

  if (loading) {
    return <LoadingPanel label="Loading transparency portal" />;
  }

  return (
    <div className="space-y-8">
      <section className="rounded-[2rem] bg-slate-900 px-8 py-10 text-white shadow-xl">
        <p className="text-[11px] font-bold uppercase tracking-[0.3em] text-red-300">
          {staffView ? 'Organization Transparency Portal' : 'Public Transparency Portal'}
        </p>
        <h1 className="mt-3 text-4xl font-black tracking-tight">
          {staffView ? 'Your organization open tenders and awards' : supplierView ? 'Active tenders and your tender workflow' : 'Open tenders and published awards'}
        </h1>
        <p className="mt-3 max-w-2xl text-slate-300">
          {staffView
            ? 'This view is scoped to the current organization so staff only see their own public tender activity.'
            : supplierView
              ? 'Suppliers can browse active tenders and keep seeing the tenders they already applied to as workflow moves forward.'
              : 'Browse open tenders in a longer-form list that keeps each card height independent.'}
        </p>
      </section>

      {message ? (
        <div className="rounded-2xl border border-red-100 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
          {message}
        </div>
      ) : null}

      <section className="grid gap-4 rounded-[2rem] border border-slate-200 bg-white p-5 shadow-sm lg:grid-cols-[minmax(0,1fr)_auto_auto_auto] lg:items-center">
        <label className="relative">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="w-full rounded-2xl border border-slate-200 bg-slate-50 py-3 pl-11 pr-4 outline-none transition focus:border-red-600"
            placeholder={staffView ? 'Search organization tenders' : 'Search public tenders'}
          />
        </label>
        <PortalStat label="Visible Tenders" value={filteredTenders.length} />
        <PortalStat label="Published Awards" value={awards.length} />
        <PortalStat label="Open Results" value={paginatedTenders.length} />
      </section>

      <PaginationBar
        page={page}
        totalPages={totalPages}
        totalItems={filteredTenders.length}
        itemLabel={`tender${filteredTenders.length === 1 ? '' : 's'}`}
        pageSize={pageSize}
        pageSizeOptions={[4, 5, 8, 10]}
        onPageSizeChange={setPageSize}
        onPrevious={() => setPage((prev) => Math.max(prev - 1, 1))}
        onNext={() => setPage((prev) => Math.min(prev + 1, totalPages))}
      />

      <section className="grid items-start gap-8 xl:grid-cols-[minmax(0,1.25fr)_360px]">
        <div className="space-y-5">
          {paginatedTenders.length ? (
            paginatedTenders.map((tender) => (
              <article key={tender.id} className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
                <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">{tender.reference_number}</p>
                    <h2 className="mt-2 text-2xl font-black tracking-tight text-slate-950">{tender.title}</h2>
                    <p className="mt-2 text-sm text-slate-500">{tender.sponsoring_department}</p>
                    <p className="mt-4 text-sm leading-7 text-slate-600">{tender.description || 'No tender description was published for this notice.'}</p>
                    <Link
                      to={`/transparency/${tender.public_slug}`}
                      className="mt-6 inline-flex items-center gap-2 text-sm font-bold text-red-600"
                    >
                      View details
                      <ArrowRight size={16} />
                    </Link>
                  </div>

                  <div className="grid items-start gap-3">
                    <TenderMetaCard label="Application Scope" value={formatTenderScopeLabel(tender)} />
                    <TenderMetaCard label="Tender Location" value={formatTenderLocationLabel(tender)} />
                    <TenderMetaCard label="Closing Time" value={formatDate(tender.closing_at)} />
                    {supplierView ? (
                      <TenderMetaCard label="Workflow Status" value={(tender.effective_status || tender.status || 'unknown').replace(/_/g, ' ')} />
                    ) : null}
                  </div>
                </div>
              </article>
            ))
          ) : (
            <div className="rounded-[2rem] border border-dashed border-slate-200 bg-white px-6 py-16 text-center text-slate-400">
              {staffView ? 'No open tenders available for your organization.' : 'No public tenders available.'}
            </div>
          )}
        </div>

        <aside className="self-start rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center gap-3">
            <Award className="text-red-600" size={20} />
            <h2 className="text-lg font-black tracking-tight">Published awards</h2>
          </div>
          <div className="mt-5 space-y-4">
            {awards.length ? (
              awards.slice(0, 8).map((award) => (
                <article key={award.id} className="self-start rounded-[1.5rem] border border-slate-200 bg-slate-50 p-4">
                  <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">
                    {award.tender_reference}
                  </p>
                  <p className="mt-2 font-black text-slate-900">{award.tender_title}</p>
                  <p className="mt-2 text-sm text-slate-600">{award.winning_company}</p>
                  <p className="mt-3 text-xs uppercase tracking-[0.2em] text-slate-400">{formatDate(award.awarded_at)}</p>
                </article>
              ))
            ) : (
              <p className="rounded-[1.5rem] border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-400">
                {staffView ? 'No published awards available for your organization.' : 'No public awards available.'}
              </p>
            )}
          </div>
        </aside>
      </section>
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

function PortalStat({ label, value }) {
  return (
    <div className="self-start rounded-[1.5rem] border border-slate-200 bg-slate-50 px-4 py-3 text-center">
      <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-slate-400">{label}</p>
      <p className="mt-2 text-2xl font-black text-slate-900">{value}</p>
    </div>
  );
}

function TenderMetaCard({ label, value }) {
  return (
    <div className="self-start rounded-[1.5rem] border border-slate-200 bg-slate-50 px-4 py-4">
      <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-slate-400">{label}</p>
      <p className="mt-2 text-sm font-medium leading-6 text-slate-700">{value}</p>
    </div>
  );
}
