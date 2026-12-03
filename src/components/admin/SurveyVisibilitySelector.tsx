import React from 'react';
import { Globe, Store, Check, ShieldAlert } from 'lucide-react';

interface SurveyVisibilitySelectorProps {
  value: 'all' | 'vendors_only';
  onChange: (value: 'all' | 'vendors_only') => void;
  strictIpCheck?: boolean;
  onStrictIpCheckChange?: (enabled: boolean) => void;
}

const SurveyVisibilitySelector: React.FC<SurveyVisibilitySelectorProps> = ({
  value,
  onChange,
  strictIpCheck = true,
  onStrictIpCheckChange,
}) => {
  const options: Array<{
    id: 'all' | 'vendors_only';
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
  ];

  return (
    <div className="pt-4 border-t-2 border-navy/10 space-y-3">
      <div>
        <h4 className="font-outfit font-bold text-base text-navy">
          Survey Visibility & Audience Access
        </h4>
        <p className="font-jakarta text-xs text-navy/60">
          Choose whether normal panel users can see this survey on the main panel page or only vendors/admins.
        </p>
      </div>

      <div className="grid sm:grid-cols-2 gap-4">
        {options.map((opt) => {
          const Icon = opt.icon;
          const selected = value === opt.id;
          const isVendorOnly = opt.id === 'vendors_only';
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChange(opt.id)}
              className={`relative text-left p-4 border-2 border-navy rounded-2xl transition-all ${
                selected
                  ? isVendorOnly
                    ? 'bg-navy text-white shadow-hard scale-[1.01]'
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
                      isVendorOnly ? 'bg-yellow text-navy' : 'bg-white text-violet'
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

      {onStrictIpCheckChange && (
        <div
          onClick={() => onStrictIpCheckChange(!strictIpCheck)}
          className={`flex items-center justify-between gap-3 p-3.5 rounded-2xl border-2 cursor-pointer transition-all ${
            strictIpCheck
              ? 'bg-pink/10 border-navy'
              : 'bg-white border-navy/25 hover:border-navy'
          }`}
        >
          <div className="flex items-center gap-3">
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center border-2 shrink-0 ${
                strictIpCheck
                  ? 'bg-navy text-yellow border-navy'
                  : 'bg-periwinkle text-navy-light border-navy/20'
              }`}
            >
              <ShieldAlert className="w-4 h-4" />
            </div>
            <div>
              <p className="font-outfit font-bold text-sm text-navy">
                Duplicate IP Security Terminate
              </p>
              <p className="font-jakarta text-xs text-navy-light">
                Automatically send repeat visitors from the same IP (vendor or panel link) to Security Terminated.
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={strictIpCheck}
            className={`w-12 h-7 rounded-full border-2 border-navy p-0.5 transition-colors shrink-0 ${
              strictIpCheck ? 'bg-violet' : 'bg-slate-200'
            }`}
          >
            <div
              className={`w-5 h-5 rounded-full bg-white border border-navy transition-transform ${
                strictIpCheck ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>
      )}
    </div>
  );
};

export default SurveyVisibilitySelector;
