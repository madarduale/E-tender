export default function PaginationBar({
  page,
  totalPages,
  totalItems,
  itemLabel = 'items',
  pageSize,
  pageSizeOptions = [],
  onPageSizeChange,
  onPrevious,
  onNext,
}) {
  return (
    <section className="flex flex-col gap-3 rounded-[1.5rem] border border-slate-200 bg-white px-5 py-4 text-sm text-slate-500 shadow-sm md:flex-row md:items-center md:justify-between">
      <div className="flex flex-wrap items-center gap-3">
        <p>
          Showing page {totalPages ? page : 0} of {totalPages || 0} with {totalItems} matching {itemLabel}.
        </p>
        {pageSizeOptions.length && onPageSizeChange ? (
          <label className="flex items-center gap-2">
            <span className="text-xs font-bold uppercase tracking-[0.18em] text-slate-400">Rows</span>
            <select
              value={pageSize}
              onChange={(event) => onPageSizeChange(Number(event.target.value))}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none transition focus:border-red-600"
            >
              {pageSizeOptions.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>
      <div className="flex gap-3">
        <button
          type="button"
          disabled={page <= 1}
          onClick={onPrevious}
          className="rounded-2xl border border-slate-200 px-4 py-2 font-bold text-slate-600 transition hover:border-red-200 hover:text-red-600 disabled:opacity-50"
        >
          Previous
        </button>
        <button
          type="button"
          disabled={!totalPages || page >= totalPages}
          onClick={onNext}
          className="rounded-2xl border border-slate-200 px-4 py-2 font-bold text-slate-600 transition hover:border-red-200 hover:text-red-600 disabled:opacity-50"
        >
          Next
        </button>
      </div>
    </section>
  );
}
