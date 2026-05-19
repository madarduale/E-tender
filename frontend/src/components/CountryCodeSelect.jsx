import { useEffect, useMemo, useState } from 'react';
import { ALL_COUNTRY_OPTIONS } from '../data/countries';

function formatCountryLabel(country) {
  return country ? `${country.name} (${country.code})` : '';
}

export default function CountryCodeSelect({
  value,
  onChange,
  placeholder = 'Search country',
  disabled = false,
  className = '',
  options = ALL_COUNTRY_OPTIONS,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const selectedCountry = useMemo(
    () => options.find((country) => country.code === value) || null,
    [options, value],
  );

  const filteredCountries = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) {
      return options.slice(0, 10);
    }

    return options.filter((country) =>
      `${country.name} ${country.code}`.toLowerCase().includes(needle),
    ).slice(0, 10);
  }, [options, query]);

  useEffect(() => {
    if (!open) {
      setQuery(formatCountryLabel(selectedCountry));
    }
  }, [open, selectedCountry]);

  function handleSelect(code) {
    const match = options.find((country) => country.code === code) || null;
    onChange(match?.code || '');
    setQuery(formatCountryLabel(match));
    setOpen(false);
  }

  return (
    <div className={`relative ${className}`}>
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
            setQuery(formatCountryLabel(selectedCountry));
          }, 120);
        }}
        placeholder={placeholder}
        className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 outline-none transition focus:border-red-600 focus:shadow-[0_0_0_3px_rgba(220,38,38,0.08)]"
      />

      {open ? (
        <div className="absolute z-30 mt-2 max-h-64 w-full overflow-y-auto rounded-2xl border border-slate-200 bg-white p-2 shadow-xl">
          {filteredCountries.length ? (
            filteredCountries.map((country) => (
              <button
                key={country.code}
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => handleSelect(country.code)}
                className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-sm transition ${
                  value === country.code ? 'bg-red-50 text-red-600' : 'text-slate-700 hover:bg-slate-50'
                }`}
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
