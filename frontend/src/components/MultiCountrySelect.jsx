import { useEffect, useMemo, useState } from 'react';
import { ALL_COUNTRY_OPTIONS } from '../data/countries';

function formatCountryLabel(country) {
  return country ? `${country.name} (${country.code})` : '';
}

export default function MultiCountrySelect({
  values,
  onChange,
  placeholder = 'Search countries',
  disabled = false,
  options = ALL_COUNTRY_OPTIONS,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const selectedCountries = useMemo(
    () => values.map((code) => options.find((country) => country.code === code)).filter(Boolean),
    [options, values],
  );

  const filteredCountries = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const remaining = options.filter((country) => !values.includes(country.code));
    if (!needle) {
      return remaining.slice(0, 10);
    }
    return remaining.filter((country) =>
      `${country.name} ${country.code}`.toLowerCase().includes(needle),
    ).slice(0, 10);
  }, [options, query, values]);

  useEffect(() => {
    if (!open) {
      setQuery('');
    }
  }, [open]);

  function addCountry(code) {
    if (!code || values.includes(code)) {
      return;
    }
    onChange([...values, code]);
    setQuery('');
  }

  function removeCountry(code) {
    onChange(values.filter((value) => value !== code));
  }

  return (
    <div className="relative">
      <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
        <div className="flex flex-wrap gap-2">
          {selectedCountries.length ? (
            selectedCountries.map((country) => (
              <button
                key={country.code}
                type="button"
                onClick={() => removeCountry(country.code)}
                className="rounded-full bg-white px-3 py-1 text-sm font-medium text-slate-700 ring-1 ring-slate-200 transition hover:text-red-600 hover:ring-red-200"
              >
                {formatCountryLabel(country)}
              </button>
            ))
          ) : (
            <span className="text-sm text-slate-400">No countries selected yet.</span>
          )}
        </div>
        <input
          type="text"
          value={query}
          disabled={disabled}
          onFocus={() => setOpen(true)}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
          }}
          onBlur={() => {
            window.setTimeout(() => {
              setOpen(false);
              setQuery('');
            }, 120);
          }}
          placeholder={placeholder}
          className="mt-3 w-full bg-transparent text-sm outline-none placeholder:text-slate-400"
        />
      </div>

      {open ? (
        <div className="absolute z-30 mt-2 max-h-64 w-full overflow-y-auto rounded-2xl border border-slate-200 bg-white p-2 shadow-xl">
          {filteredCountries.length ? (
            filteredCountries.map((country) => (
              <button
                key={country.code}
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => addCountry(country.code)}
                className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-sm text-slate-700 transition hover:bg-slate-50"
              >
                <span>{country.name}</span>
                <span className="font-bold uppercase tracking-[0.2em] text-slate-400">{country.code}</span>
              </button>
            ))
          ) : (
            <div className="px-3 py-4 text-sm text-slate-500">No matching countries.</div>
          )}
        </div>
      ) : null}
    </div>
  );
}
