import { useState } from 'react';

function normalizeValue(value) {
  return String(value || '').trim();
}

export default function TagMultiSelect({
  values,
  onChange,
  placeholder = 'Type and press Enter',
  emptyLabel = 'No values selected yet.',
}) {
  const [query, setQuery] = useState('');

  function addValue(rawValue) {
    const value = normalizeValue(rawValue);
    if (!value) {
      return;
    }
    const exists = values.some((item) => item.toLowerCase() === value.toLowerCase());
    if (exists) {
      setQuery('');
      return;
    }
    onChange([...values, value]);
    setQuery('');
  }

  function removeValue(value) {
    onChange(values.filter((item) => item.toLowerCase() !== value.toLowerCase()));
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
      <div className="flex flex-wrap gap-2">
        {values.length ? (
          values.map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => removeValue(value)}
              className="rounded-full bg-white px-3 py-1 text-sm font-medium text-slate-700 ring-1 ring-slate-200 transition hover:text-red-600 hover:ring-red-200"
            >
              {value}
            </button>
          ))
        ) : (
          <span className="text-sm text-slate-400">{emptyLabel}</span>
        )}
      </div>
      <input
        type="text"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ',') {
            event.preventDefault();
            addValue(query);
          }
        }}
        onBlur={() => addValue(query)}
        placeholder={placeholder}
        className="mt-3 w-full bg-transparent text-sm outline-none placeholder:text-slate-400"
      />
    </div>
  );
}
