export function Metric({ label, value }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
      <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-slate-500">{label}</p>
      <p className="mt-2 text-lg font-semibold tracking-tight text-slate-900">{value}</p>
    </div>
  );
}

export function WorkflowSteps({ activeStep }) {
  const steps = ['Tender locked', 'Open for evaluation', 'Evaluate bids', 'Complete'];
  return (
    <div className="mb-5 grid gap-3 md:grid-cols-4">
      {steps.map((step, index) => {
        const number = index + 1;
        const active = number <= activeStep;
        return (
          <div
            key={step}
            className={`rounded-lg border px-4 py-3 transition ${
              active ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-600'
            }`}
          >
            <p className={`text-[10px] font-medium uppercase tracking-[0.16em] ${active ? 'text-red-200' : 'text-slate-500'}`}>
              Step {number}
            </p>
            <p className="mt-1 text-sm font-medium">{step}</p>
          </div>
        );
      })}
    </div>
  );
}

export function StatusPill({ tone = 'gray', children }) {
  const classes = tone === 'red'
    ? 'border-red-200 bg-red-50 text-[#E30613]'
    : tone === 'dark'
      ? 'border-slate-900 bg-slate-900 text-white'
      : 'border-slate-200 bg-slate-50 text-slate-700';
  return <span className={`rounded-full border px-3 py-1 text-[11px] font-medium uppercase tracking-[0.16em] ${classes}`}>{children}</span>;
}
