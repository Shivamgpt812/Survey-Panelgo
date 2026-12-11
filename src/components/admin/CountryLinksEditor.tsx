import React from 'react';
import { Globe, Plus, Trash2, ShieldCheck } from 'lucide-react';
import { ALL_COUNTRIES, POPULAR_COUNTRIES } from '@/lib/countries';
import type { CountryLink } from '@/types';

interface CountryLinksEditorProps {
  value: CountryLink[];
  onChange: (links: CountryLink[]) => void;
  onSyncAllowedCountries?: (countryCodes: string[]) => void;
}

const CountryLinksEditor: React.FC<CountryLinksEditorProps> = ({
  value,
  onChange,
  onSyncAllowedCountries,
}) => {
  const usedCodes = new Set(value.map((row) => row.countryCode.toUpperCase()));

  const handleAddRow = () => {
    const nextCountry =
      POPULAR_COUNTRIES.find((opt) => !usedCodes.has(opt.code))?.code ||
      ALL_COUNTRIES.find((opt) => !usedCodes.has(opt.code))?.code ||
      'US';
    onChange([...value, { countryCode: nextCountry, link: '' }]);
  };

  const handleUpdateRow = (index: number, patch: Partial<CountryLink>) => {
    const next = value.map((row, i) =>
      i === index
        ? {
            ...row,
            ...patch,
            countryCode:
              patch.countryCode !== undefined
                ? patch.countryCode.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2)
                : row.countryCode,
          }
        : row
    );
    onChange(next);
  };

  const handleRemoveRow = (index: number) => {
    onChange(value.filter((_, i) => i !== index));
  };

  const validCodes = Array.from(
    new Set(
      value
        .filter((r) => /^[A-Z]{2}$/.test(r.countryCode) && r.link.trim() !== '')
        .map((r) => r.countryCode)
    )
  );

  return (
    <div className="p-4 rounded-2xl border-2 border-navy bg-periwinkle/40 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-start gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-violet text-white flex items-center justify-center shrink-0">
            <Globe className="w-4 h-4" />
          </div>
          <div>
            <h4 className="font-outfit font-bold text-sm text-navy">
              Country → Survey Link Mapping (Optional)
            </h4>
            <p className="font-jakarta text-xs text-navy/65">
              Route each country&apos;s visitors to its own external URL using one shared survey link.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onSyncAllowedCountries && validCodes.length > 0 && (
            <button
              type="button"
              onClick={() => onSyncAllowedCountries(validCodes)}
              className="px-3 py-1.5 rounded-xl border-2 border-navy bg-white hover:bg-green/40 font-outfit font-bold text-xs text-navy inline-flex items-center gap-1 transition-colors"
              title="Set Allowed Countries to match these mapped countries"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
              Sync Allowed Countries ({validCodes.length})
            </button>
          )}
          <button
            type="button"
            onClick={handleAddRow}
            className="px-3 py-1.5 rounded-xl border-2 border-navy bg-violet text-white hover:bg-violet-dark font-outfit font-bold text-xs inline-flex items-center gap-1 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Country Link
          </button>
        </div>
      </div>

      {value.length > 0 && (
        <div className="space-y-2.5 pt-1">
          {value.map((row, idx) => {
            const isKnown = ALL_COUNTRIES.some((o) => o.code === row.countryCode);
            return (
              <div
                key={idx}
                className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 p-2.5 rounded-xl border-2 border-navy/15 bg-white"
              >
                <div className="flex items-center gap-2 sm:w-56 shrink-0">
                  <select
                    value={isKnown ? row.countryCode : '__CUSTOM__'}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === '__CUSTOM__') {
                        handleUpdateRow(idx, { countryCode: '' });
                      } else {
                        handleUpdateRow(idx, { countryCode: val });
                      }
                    }}
                    className="flex-1 px-3 py-2 bg-white border-2 border-navy rounded-xl font-jakarta text-xs font-semibold text-navy focus:outline-none"
                  >
                    <optgroup label="Popular Countries">
                      {POPULAR_COUNTRIES.map((opt) => (
                        <option key={`pop_${opt.code}`} value={opt.code}>
                          {opt.code} - {opt.name}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="All Countries (A-Z)">
                      {ALL_COUNTRIES.map((opt) => (
                        <option key={opt.code} value={opt.code}>
                          {opt.code} - {opt.name}
                        </option>
                      ))}
                    </optgroup>
                    <option value="__CUSTOM__">Other (Custom ISO)</option>
                  </select>
                  {!isKnown && (
                    <input
                      type="text"
                      value={row.countryCode}
                      onChange={(e) => handleUpdateRow(idx, { countryCode: e.target.value })}
                      placeholder="ISO"
                      maxLength={2}
                      className="w-16 px-2 py-2 bg-white border-2 border-navy rounded-xl font-mono text-xs uppercase text-navy text-center focus:outline-none"
                      required
                    />
                  )}
                </div>

                <input
                  type="url"
                  value={row.link}
                  onChange={(e) => handleUpdateRow(idx, { link: e.target.value })}
                  placeholder={`https://example.com/survey-${(row.countryCode || 'country').toLowerCase()}?uid=[identifier]`}
                  className="flex-1 min-w-0 px-3 py-2 bg-white border-2 border-navy rounded-xl font-jakarta text-sm text-navy placeholder:text-navy/45 focus:outline-none focus:shadow-[3px_3px_0_#7B61FF]"
                  required
                />

                <button
                  type="button"
                  onClick={() => handleRemoveRow(idx)}
                  title="Remove country link"
                  className="p-2 rounded-xl text-rose-500 hover:bg-rose-50 border border-transparent hover:border-rose-200 transition-colors self-end sm:self-center shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default CountryLinksEditor;
