import React, { useState } from 'react';
import { Globe, Store, UserCheck, Check, ShieldAlert, MapPin, Plus, X, Users } from 'lucide-react';

const PRESET_COUNTRIES: Array<{ code: string; name: string }> = [
  { code: 'US', name: 'United States' },
  { code: 'GB', name: 'United Kingdom' },
  { code: 'CA', name: 'Canada' },
  { code: 'AU', name: 'Australia' },
  { code: 'IN', name: 'India' },
  { code: 'DE', name: 'Germany' },
  { code: 'FR', name: 'France' },
  { code: 'ES', name: 'Spain' },
  { code: 'IT', name: 'Italy' },
  { code: 'NL', name: 'Netherlands' },
  { code: 'BR', name: 'Brazil' },
  { code: 'MX', name: 'Mexico' },
  { code: 'JP', name: 'Japan' },
  { code: 'SG', name: 'Singapore' },
  { code: 'AE', name: 'UAE' },
  { code: 'SA', name: 'Saudi Arabia' },
  { code: 'ZA', name: 'South Africa' },
  { code: 'NZ', name: 'New Zealand' },
];

export type SurveyVisibilityOption = 'all' | 'vendors_only' | 'panelist_only';

interface SurveyVisibilitySelectorProps {
  value: SurveyVisibilityOption;
  onChange: (value: SurveyVisibilityOption) => void;
  strictIpCheck?: boolean;
  onStrictIpCheckChange?: (enabled: boolean) => void;
  strictUidCheck?: boolean;
  onStrictUidCheckChange?: (enabled: boolean) => void;
  allowedCountries?: string[];
  onAllowedCountriesChange?: (countries: string[]) => void;
  assignedPanelists?: string[];
  onAssignedPanelistsChange?: (panelistIds: string[]) => void;
  panelistsList?: Array<{ id: string; name: string; email: string }>;
}

const SurveyVisibilitySelector: React.FC<SurveyVisibilitySelectorProps> = ({
  value,
  onChange,
  strictIpCheck = true,
  onStrictIpCheckChange,
  strictUidCheck = true,
  onStrictUidCheckChange,
  allowedCountries = [],
  onAllowedCountriesChange,
  assignedPanelists = [],
  onAssignedPanelistsChange,
  panelistsList = [],
}) => {
  const [customCountryInput, setCustomCountryInput] = useState('');
  const [geoRestricted, setGeoRestricted] = useState(allowedCountries.length > 0);
  const showCountryList = geoRestricted || allowedCountries.length > 0;
  const options: Array<{
    id: SurveyVisibilityOption;
    title: string;
    subtitle: string;
    badge: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      id: 'all',
      title: 'All Users & Vendors',
      subtitle: 'Visible to normal panel users on their dashboard and available for vendor tracking links.',
      badge: 'Public + Vendor',
      icon: Globe,
    },
    {
      id: 'vendors_only',
      title: 'Vendors Only',
      subtitle: 'Hidden from normal panel users. Only Admin, Sub-Admins & vendor links can access it.',
      badge: 'Private / Vendor Only',
      icon: Store,
    },
    {
      id: 'panelist_only',
      title: 'Panelist',
      subtitle: 'Hidden from public users & vendors. Only assigned Panelist IDs see this on their dashboard (no rewards).',
      badge: 'Private / Panelist Only',
      icon: UserCheck,
    },
  ];

  const handleTogglePanelist = (id: string) => {
    if (!onAssignedPanelistsChange) return;
    if (assignedPanelists.includes(id)) {
      onAssignedPanelistsChange(assignedPanelists.filter((item) => item !== id));
    } else {
      onAssignedPanelistsChange([...assignedPanelists, id]);
    }
  };

  return (
    <div className="pt-4 border-t-2 border-navy/10 space-y-3">
      <div>
        <h4 className="font-outfit font-bold text-base text-navy">
          Survey Visibility & Audience Access
        </h4>
        <p className="font-jakarta text-xs text-navy/60">
          Choose whether normal panel users, vendors, or internal Panelists can see and access this survey.
        </p>
      </div>

      <div className="grid sm:grid-cols-3 gap-4">
        {options.map((opt) => {
          const Icon = opt.icon;
          const selected = value === opt.id;
          const isVendorOnly = opt.id === 'vendors_only';
          const isPanelistOnly = opt.id === 'panelist_only';
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChange(opt.id)}
              className={`relative text-left p-4 border-2 border-navy rounded-2xl transition-all ${
                selected
                  ? isVendorOnly
                    ? 'bg-navy text-white shadow-hard scale-[1.01]'
                    : isPanelistOnly
                    ? 'bg-teal text-white shadow-hard scale-[1.01]'
                    : 'bg-violet text-white shadow-hard scale-[1.01]'
                  : 'bg-white text-navy hover:bg-periwinkle/60'
              }`}
            >
              <div className="flex items-start justify-between gap-2 mb-2">
                <div className="flex items-center gap-2.5">
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center border-2 ${
                      selected
                        ? isVendorOnly
                          ? 'bg-yellow text-navy border-yellow'
                          : isPanelistOnly
                          ? 'bg-white text-teal border-white'
                          : 'bg-white text-violet border-white'
                        : 'bg-periwinkle text-navy border-navy/20'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="font-outfit font-bold text-sm">{opt.title}</p>
                    <span
                      className={`inline-block font-mono text-[10px] uppercase tracking-wide px-2 py-0.5 rounded-full mt-0.5 ${
                        selected
                          ? isVendorOnly
                            ? 'bg-yellow/20 text-yellow'
                            : 'bg-white/20 text-white'
                          : 'bg-periwinkle text-navy-light'
                      }`}
                    >
                      {opt.badge}
                    </span>
                  </div>
                </div>
                {selected && (
                  <div
                    className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${
                      isVendorOnly
                        ? 'bg-yellow text-navy'
                        : isPanelistOnly
                        ? 'bg-white text-teal'
                        : 'bg-white text-violet'
                    }`}
                  >
                    <Check className="w-3.5 h-3.5 stroke-[3]" />
                  </div>
                )}
              </div>
              <p
                className={`font-jakarta text-xs leading-relaxed ${
                  selected ? 'text-white/90' : 'text-navy-light'
                }`}
              >
                {opt.subtitle}
              </p>
            </button>
          );
        })}
      </div>

      {value === 'panelist_only' && (
        <div className="p-4 rounded-2xl border-2 border-navy bg-mint/15 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-teal text-white flex items-center justify-center shrink-0">
                <Users className="w-4 h-4" />
              </div>
              <div>
                <p className="font-outfit font-bold text-sm text-navy">
                  Panelist Survey Assignment
                </p>
                <p className="font-jakarta text-xs text-navy/70">
                  {assignedPanelists.length === 0
                    ? 'Assigned to ALL active Panelists (rewards & points hidden).'
                    : `Assigned to ${assignedPanelists.length} specific Panelist${assignedPanelists.length === 1 ? '' : 's'} (rewards & points hidden).`}
                </p>
              </div>
            </div>
            {onAssignedPanelistsChange && (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onAssignedPanelistsChange([])}
                  className={`px-3 py-1.5 rounded-xl font-outfit font-bold text-xs border-2 border-navy transition-all ${
                    assignedPanelists.length === 0
                      ? 'bg-teal text-white shadow-hard-sm'
                      : 'bg-white text-navy hover:bg-periwinkle'
                  }`}
                >
                  All Panelists
                </button>
                {panelistsList.length > 0 && assignedPanelists.length === 0 && (
                  <button
                    type="button"
                    onClick={() => onAssignedPanelistsChange(panelistsList.map((p) => p.id))}
                    className="px-3 py-1.5 rounded-xl font-outfit font-bold text-xs border-2 border-navy bg-white text-navy hover:bg-periwinkle transition-all"
                  >
                    Select Specific
                  </button>
                )}
              </div>
            )}
          </div>

          {onAssignedPanelistsChange && panelistsList.length > 0 && (
            <div className="pt-2 border-t border-navy/10">
              <p className="font-jakarta text-xs text-navy/70 mb-2">
                Leave unselected to assign to <strong>all panelists</strong>, or pick specific Panelist IDs:
              </p>
              <div className="flex flex-wrap gap-2">
                {panelistsList.map((panelist) => {
                  const isAssigned = assignedPanelists.includes(panelist.id);
                  return (
                    <button
                      key={panelist.id}
                      type="button"
                      onClick={() => handleTogglePanelist(panelist.id)}
                      className={`px-3 py-1.5 rounded-xl border-2 text-xs font-outfit font-semibold transition-all ${
                        isAssigned
                          ? 'bg-navy text-white border-navy shadow-hard-sm'
                          : 'bg-white text-navy border-navy/30 hover:border-navy'
                      }`}
                    >
                      {isAssigned ? '✓ ' : ''}
                      {panelist.name} ({panelist.email})
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {[
        onStrictIpCheckChange && {
          key: 'ip',
          enabled: strictIpCheck,
          onToggle: () => onStrictIpCheckChange(!strictIpCheck),
          title: 'Duplicate IP Security Terminate',
          subtitle:
            'Automatically send repeat visitors from the same IP (vendor or panel link) to Security Terminated.',
        },
        onStrictUidCheckChange && {
          key: 'uid',
          enabled: strictUidCheck,
          onToggle: () => onStrictUidCheckChange(!strictUidCheck),
          title: 'Duplicate UID Terminate Redirect',
          subtitle:
            'Automatically send anyone reusing the same UID on this survey to the Terminate redirect (status 2).',
        },
      ]
        .filter((item): item is NonNullable<typeof item> => Boolean(item))
        .map((toggle) => (
          <div
            key={toggle.key}
            onClick={toggle.onToggle}
            className={`flex items-center justify-between gap-3 p-3.5 rounded-2xl border-2 cursor-pointer transition-all ${
              toggle.enabled
                ? 'bg-pink/10 border-navy'
                : 'bg-white border-navy/25 hover:border-navy'
            }`}
          >
            <div className="flex items-center gap-3">
              <div
                className={`w-9 h-9 rounded-xl flex items-center justify-center border-2 shrink-0 ${
                  toggle.enabled
                    ? 'bg-navy text-yellow border-navy'
                    : 'bg-periwinkle text-navy-light border-navy/20'
                }`}
              >
                <ShieldAlert className="w-4 h-4" />
              </div>
              <div>
                <p className="font-outfit font-bold text-sm text-navy">{toggle.title}</p>
                <p className="font-jakarta text-xs text-navy-light">{toggle.subtitle}</p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={toggle.enabled}
              className={`w-12 h-7 rounded-full border-2 border-navy p-0.5 transition-colors shrink-0 ${
                toggle.enabled ? 'bg-violet' : 'bg-slate-200'
              }`}
            >
              <div
                className={`w-5 h-5 rounded-full bg-white border border-navy transition-transform ${
                  toggle.enabled ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        ))}

      {onAllowedCountriesChange && (
        <div className="p-4 rounded-2xl border-2 border-navy/20 bg-white space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div
                className={`w-9 h-9 rounded-xl flex items-center justify-center border-2 shrink-0 ${
                  showCountryList
                    ? 'bg-violet text-white border-navy'
                    : 'bg-periwinkle text-navy-light border-navy/20'
                }`}
              >
                <MapPin className="w-4 h-4" />
              </div>
              <div>
                <p className="font-outfit font-bold text-sm text-navy">
                  Allowed Countries (IP Geo Restriction)
                </p>
                <p className="font-jakarta text-xs text-navy-light">
                  Restrict survey access by visitor IP country. Outside visitors get Security Terminated.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setGeoRestricted(false);
                  onAllowedCountriesChange([]);
                }}
                className={`px-3 py-1.5 rounded-xl border-2 font-jakarta text-xs font-semibold transition-all ${
                  !showCountryList
                    ? 'bg-violet text-white border-navy shadow-hard'
                    : 'bg-periwinkle/50 text-navy border-navy/20 hover:border-navy'
                }`}
              >
                All Countries
              </button>
              <button
                type="button"
                onClick={() => {
                  setGeoRestricted(true);
                  if (allowedCountries.length === 0) {
                    onAllowedCountriesChange(['US']);
                  }
                }}
                className={`px-3 py-1.5 rounded-xl border-2 font-jakarta text-xs font-semibold transition-all ${
                  showCountryList
                    ? 'bg-navy text-yellow border-navy shadow-hard'
                    : 'bg-periwinkle/50 text-navy border-navy/20 hover:border-navy'
                }`}
              >
                Specific Countries
              </button>
            </div>
          </div>

          {showCountryList && (
            <div className="pt-3 border-t border-navy/10 space-y-3">
              <div className="flex flex-wrap gap-2">
                {PRESET_COUNTRIES.map((c) => {
                  const active = allowedCountries.includes(c.code);
                  return (
                    <button
                      key={c.code}
                      type="button"
                      onClick={() => {
                        if (active) {
                          const next = allowedCountries.filter((x) => x !== c.code);
                          onAllowedCountriesChange(next);
                        } else {
                          onAllowedCountriesChange([...allowedCountries, c.code]);
                        }
                      }}
                      className={`px-3 py-1.5 rounded-xl border-2 font-jakarta text-xs font-semibold flex items-center gap-1.5 transition-all ${
                        active
                          ? 'bg-violet text-white border-navy shadow-[2px_2px_0_#1E293B]'
                          : 'bg-periwinkle/40 text-navy border-navy/15 hover:border-violet'
                      }`}
                    >
                      <span className="font-mono font-bold">{c.code}</span>
                      <span>{c.name}</span>
                      {active && <Check className="w-3 h-3" />}
                    </button>
                  );
                })}

                {allowedCountries
                  .filter((code) => !PRESET_COUNTRIES.some((p) => p.code === code))
                  .map((customCode) => (
                    <button
                      key={customCode}
                      type="button"
                      onClick={() =>
                        onAllowedCountriesChange(allowedCountries.filter((x) => x !== customCode))
                      }
                      className="px-3 py-1.5 rounded-xl border-2 bg-violet text-white border-navy font-mono text-xs font-bold flex items-center gap-1.5"
                    >
                      {customCode}
                      <X className="w-3 h-3" />
                    </button>
                  ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  maxLength={2}
                  value={customCountryInput}
                  onChange={(e) => setCustomCountryInput(e.target.value.toUpperCase())}
                  placeholder="ISO code (e.g. NZ, IE, PH)"
                  className="px-3 py-1.5 bg-white border-2 border-navy/25 rounded-xl font-mono text-xs text-navy uppercase w-48 focus:outline-none focus:border-violet"
                />
                <button
                  type="button"
                  onClick={() => {
                    const code = customCountryInput.trim().toUpperCase();
                    if (/^[A-Z]{2}$/.test(code) && !allowedCountries.includes(code)) {
                      onAllowedCountriesChange([...allowedCountries, code]);
                      setCustomCountryInput('');
                    }
                  }}
                  className="px-3 py-1.5 rounded-xl border-2 border-navy bg-yellow text-navy font-jakarta text-xs font-bold flex items-center gap-1 hover:opacity-90"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Country Code
                </button>
              </div>

              <p className="font-jakarta text-xs text-navy-light">
                {allowedCountries.length > 0 ? (
                  <>
                    Allowed IP countries:{' '}
                    <span className="font-mono font-bold text-violet">
                      {allowedCountries.join(', ')}
                    </span>
                    . Everyone else receives a <strong>Security Terminated</strong> redirect.
                  </>
                ) : (
                  <span className="text-pink font-semibold">
                    No country selected — select at least one country or click "All Countries".
                  </span>
                )}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default SurveyVisibilitySelector;
