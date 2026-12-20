import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Globe, Search, X } from 'lucide-react';
import {
  ALL_COUNTRIES,
  EU_TOP_CODES,
  getCountryFlag,
  getCountryName,
  normalizeSelectedCountries,
  TIER_1_CODES,
} from '../../lib/countries';

export interface CountryMultiSelectProps {
  id?: string;
  value: string[];
  onChange: (next: string[]) => void;
  error?: string | null;
  disabled?: boolean;
}

export function CountryMultiSelect({
  id,
  value,
  onChange,
  error,
  disabled = false,
}: CountryMultiSelectProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const normalized = useMemo(() => normalizeSelectedCountries(value), [value]);
  const isInternational =
    normalized.length === 1 && normalized[0] === 'International';
  const selectedCodes = useMemo(
    () => (isInternational ? [] : normalized),
    [isInternational, normalized],
  );
  const selectedSet = useMemo(() => new Set(selectedCodes), [selectedCodes]);

  const filteredCountries = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return ALL_COUNTRIES;
    return ALL_COUNTRIES.filter(
      (country) =>
        country.name.toLowerCase().includes(term) ||
        country.code.toLowerCase().includes(term),
    );
  }, [query]);

  useEffect(() => {
    if (!open) return;

    function handleMouseDown(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    }

    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (disabled && open) {
      setOpen(false);
    }
  }, [disabled, open]);

  function toggleDropdown() {
    if (disabled) return;
    setOpen((prev) => {
      const next = !prev;
      if (next) {
        setQuery('');
        window.setTimeout(() => searchInputRef.current?.focus(), 0);
      }
      return next;
    });
  }

  function handleSelectInternational() {
    onChange(['International']);
  }

  function handleToggleCountry(code: string) {
    const upper = code.toUpperCase();
    if (isInternational) {
      onChange([upper]);
      return;
    }

    if (selectedSet.has(upper)) {
      const next = selectedCodes.filter((item) => item !== upper);
      onChange(next.length > 0 ? next : ['International']);
    } else {
      onChange([...selectedCodes, upper]);
    }
  }

  function handleRemoveCountry(code: string) {
    if (disabled) return;
    const next = selectedCodes.filter((item) => item !== code);
    onChange(next.length > 0 ? next : ['International']);
  }

  function applyPreset(codes: readonly string[]) {
    onChange(normalizeSelectedCountries([...codes]));
  }

  const previewCodes = selectedCodes.slice(0, 2);
  const overflowCount = Math.max(0, selectedCodes.length - previewCodes.length);

  return (
    <div ref={containerRef} className="relative">
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={toggleDropdown}
        className={`flex h-10 w-full items-center justify-between gap-2 rounded-lg border bg-[#060913] px-3 text-left text-xs transition focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 ${
          error
            ? 'border-red-500/70 focus:border-red-400'
            : open
              ? 'border-blue-500'
              : 'border-slate-800 hover:border-slate-700 focus:border-blue-500'
        }`}
      >
        <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
          {isInternational ? (
            <>
              <Globe
                className="h-3.5 w-3.5 shrink-0 text-blue-400"
                aria-hidden="true"
              />
              <span className="truncate font-medium text-slate-100">
                All Countries (International)
              </span>
            </>
          ) : (
            <>
              <span className="shrink-0 rounded border border-blue-500/30 bg-blue-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-blue-300">
                {selectedCodes.length}
              </span>
              {previewCodes.map((code) => (
                <span
                  key={code}
                  className="inline-flex shrink-0 items-center gap-1 rounded border border-slate-700/80 bg-slate-900 px-1.5 py-0.5 font-mono text-[11px] text-slate-200"
                >
                  <span aria-hidden="true">{getCountryFlag(code)}</span>
                  <span>{code}</span>
                </span>
              ))}
              {overflowCount > 0 ? (
                <span className="shrink-0 text-[11px] text-slate-400">
                  +{overflowCount} more
                </span>
              ) : null}
            </>
          )}
        </div>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${
            open ? 'rotate-180 text-slate-200' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label="Select allowed countries"
          className="absolute left-0 right-0 z-50 mt-1.5 overflow-hidden rounded-lg border border-slate-800 bg-[#060913] shadow-2xl shadow-black/70"
        >
          {/* Worldwide toggle */}
          <label className="flex cursor-pointer items-center justify-between gap-2 border-b border-slate-800/90 px-3 py-2.5 text-xs transition hover:bg-slate-900/70">
            <span className="flex items-center gap-2.5">
              <span
                className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition ${
                  isInternational
                    ? 'border-blue-500 bg-blue-600 text-white'
                    : 'border-slate-600 bg-slate-950'
                }`}
              >
                {isInternational ? (
                  <Check className="h-3 w-3" aria-hidden="true" />
                ) : null}
              </span>
              <input
                type="checkbox"
                checked={isInternational}
                onChange={handleSelectInternational}
                className="sr-only"
              />
              <span aria-hidden="true">🌍</span>
              <span className="font-medium text-slate-100">
                International (All Countries)
              </span>
            </span>
          </label>

          {/* Quick presets */}
          <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-800/90 bg-slate-950/60 px-3 py-2">
            <button
              type="button"
              onClick={() => applyPreset(TIER_1_CODES)}
              className="rounded border border-slate-700/80 bg-slate-900 px-2 py-1 text-[11px] font-medium text-slate-200 transition hover:border-blue-500/50 hover:bg-blue-500/10 hover:text-blue-200"
            >
              Tier 1 (US, GB, CA, AU, NZ)
            </button>
            <button
              type="button"
              onClick={() => applyPreset(EU_TOP_CODES)}
              className="rounded border border-slate-700/80 bg-slate-900 px-2 py-1 text-[11px] font-medium text-slate-200 transition hover:border-blue-500/50 hover:bg-blue-500/10 hover:text-blue-200"
            >
              Top EU
            </button>
            <button
              type="button"
              onClick={handleSelectInternational}
              className="rounded border border-slate-800 bg-transparent px-2 py-1 text-[11px] font-medium text-slate-400 transition hover:border-slate-700 hover:text-slate-200"
            >
              Clear
            </button>
          </div>

          {/* Search input */}
          <div className="relative border-b border-slate-800/90 px-3 py-2">
            <Search
              className="pointer-events-none absolute left-5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500"
              aria-hidden="true"
            />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search country name or ISO code..."
              className="h-8 w-full rounded-md border border-slate-800 bg-slate-950/90 pl-7 pr-7 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />
            {query ? (
              <button
                type="button"
                aria-label="Clear country search"
                onClick={() => setQuery('')}
                className="absolute right-5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-200"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : null}
          </div>

          {/* Country list */}
          <div
            role="listbox"
            aria-multiselectable="true"
            className="max-h-56 overflow-y-auto py-1"
          >
            {filteredCountries.length === 0 ? (
              <p className="px-3 py-4 text-center text-xs text-slate-500">
                No matching countries found.
              </p>
            ) : (
              filteredCountries.map((country) => {
                const checked = !isInternational && selectedSet.has(country.code);
                return (
                  <label
                    key={country.code}
                    className={`flex cursor-pointer items-center justify-between gap-2 px-3 py-1.5 text-xs transition ${
                      checked
                        ? 'bg-blue-500/10 text-slate-100 hover:bg-blue-500/15'
                        : 'text-slate-300 hover:bg-slate-900/80'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span
                        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition ${
                          checked
                            ? 'border-blue-500 bg-blue-600 text-white'
                            : 'border-slate-700 bg-slate-950'
                        }`}
                      >
                        {checked ? (
                          <Check className="h-3 w-3" aria-hidden="true" />
                        ) : null}
                      </span>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => handleToggleCountry(country.code)}
                        className="sr-only"
                      />
                      <span className="shrink-0" aria-hidden="true">
                        {country.flag}
                      </span>
                      <span className="truncate">{country.name}</span>
                    </span>
                    <span className="shrink-0 font-mono text-[10px] text-slate-500">
                      {country.code}
                    </span>
                  </label>
                );
              })
            )}
          </div>
        </div>
      ) : null}

      {/* Selected removable chips */}
      {!isInternational && selectedCodes.length > 0 ? (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {selectedCodes.map((code) => (
            <span
              key={code}
              title={getCountryName(code)}
              className="inline-flex items-center gap-1 rounded border border-slate-700/80 bg-slate-900/90 px-1.5 py-0.5 text-[11px] text-slate-200"
            >
              <span aria-hidden="true">{getCountryFlag(code)}</span>
              <span className="font-mono text-[10px]">{code}</span>
              <button
                type="button"
                disabled={disabled}
                aria-label={`Remove ${getCountryName(code)}`}
                onClick={() => handleRemoveCountry(code)}
                className="ml-0.5 rounded text-slate-400 transition hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <X className="h-3 w-3" aria-hidden="true" />
              </button>
            </span>
          ))}
        </div>
      ) : null}

      {error ? <p className="mt-1 text-xs text-red-400">{error}</p> : null}
    </div>
  );
}
