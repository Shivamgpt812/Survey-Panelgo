import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ClipboardList,
  Activity,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  ShieldAlert,
  RefreshCw,
  LogOut,
  ArrowLeft,
  Clock,
  Eye,
  Copy,
  X,
  Globe,
  Percent,
  Hash,
  Users,
  ShieldCheck,
  Search,
  BarChart3,
  LayoutDashboard,
  UserCheck,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from 'recharts';
import { PlayfulButton, PlayfulCard, PlayfulBadge } from '@/components/ui/playful';
import { DotGrid } from '@/components/decorations';
import { BrandLogo } from '@/components/brand/BrandLogo';
import { apiGet } from '@/lib/api';
import { generatePanelistLink } from '@/lib/vendorSession';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/useToast';
import type { PanelistStats, Survey } from '@/types';

interface PanelistRecord {
  id: string;
  surveyId: string;
  surveyTitle: string;
  pid: string;
  uid?: string;
  status: number;
  statusText: string;
  ipAddress: string;
  source: 'response' | 'redirect';
  createdAt: string;
}

const emptyStats: PanelistStats = {
  assignedSurveyCount: 0,
  totalAttempts: 0,
  completes: 0,
  terminates: 0,
  quotaFull: 0,
  securityTerminated: 0,
};

const PanelistDashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user, token, logout } = useAuth();
  const { addToast } = useToast();

  const viewPanelistId = searchParams.get('panelistId');
  const isAdminInspecting = user?.role === 'admin' && Boolean(viewPanelistId);
  const panelistUid = viewPanelistId || (user?.role === 'panelist' ? user.id : '');

  const [activeTab, setActiveTab] = useState<'overview' | 'surveys' | 'results'>('overview');
  const [surveys, setSurveys] = useState<Survey[]>([]);
  const [stats, setStats] = useState<PanelistStats>(emptyStats);
  const [records, setRecords] = useState<PanelistRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedSurvey, setSelectedSurvey] = useState<Survey | null>(null);

  const getSurveyPid = (survey: Survey) => survey.pid || survey.id;
  const getSurveyCountry = (survey: Survey) => {
    const allowed = survey.allowedCountries || [];
    const mapped = (survey.countryLinks || []).map((c) => c.countryCode);
    const combined = Array.from(new Set([...allowed, ...mapped].filter(Boolean)));
    if (combined.length > 0) {
      return combined.join(', ');
    }
    if (survey.targetCountry && survey.targetCountry.trim()) {
      return survey.targetCountry.trim();
    }
    return 'All Countries';
  };
  const getSurveyLoi = (survey: Survey) => survey.loi ?? survey.timeEstimate;
  const getSurveyIr = (survey: Survey) => survey.incidenceRatio ?? 100;
  const getSurveyQuotaText = (survey: Survey) =>
    survey.quota && survey.quota > 0 ? String(survey.quota) : 'Unlimited';
  const getFixedPanelistLink = (survey: Survey) =>
    panelistUid ? generatePanelistLink(survey.id, panelistUid, getSurveyPid(survey)) : '';

  const copyToClipboard = async (text: string, message: string) => {
    try {
      await navigator.clipboard.writeText(text);
      addToast(message, 'success');
    } catch {
      addToast('Failed to copy to clipboard', 'error');
    }
  };

  const handleCopySurveyDetails = (survey: Survey) => {
    const fixedLink = getFixedPanelistLink(survey);
    const lines = [
      `Survey Title: ${survey.title}`,
      `PID: ${getSurveyPid(survey)}`,
      `Status: ${survey.status.toUpperCase()} (${survey.isExternal ? 'External' : 'Internal'})`,
      `Country: ${getSurveyCountry(survey)}`,
      `Length of Interview (LOI): ${getSurveyLoi(survey)} minutes`,
      `Incidence Ratio (IR): ${getSurveyIr(survey)}%`,
      `Quota: ${getSurveyQuotaText(survey)}`,
      `Category: ${survey.category || 'General'}`,
      `Difficulty: ${survey.difficulty}`,
      `Target Panel: ${survey.targetPanel || 'all'}`,
    ];
    if (survey.targetRole) lines.push(`Target Role: ${survey.targetRole}`);
    if (survey.targetIndustry) lines.push(`Target Industry: ${survey.targetIndustry}`);
    if (survey.targetEmploymentStatus) lines.push(`Employment Status: ${survey.targetEmploymentStatus}`);
    lines.push(`Description: ${survey.description}`);
    if (survey.preScreener && survey.preScreener.length > 0) {
      lines.push(
        `Pre-Screener Questions (${survey.preScreener.length}): ${survey.preScreener
          .map((q, i) => `${i + 1}. ${q.question}`)
          .join(' | ')}`
      );
    }
    if (fixedLink) {
      lines.push(`Survey Link: ${fixedLink}`);
    }
    void copyToClipboard(lines.join('\n'), 'Survey details copied!');
  };

  const [surveySearch, setSurveySearch] = useState('');
  const [resultFilterStatus, setResultFilterStatus] = useState<'all' | '1' | '2' | '3' | '4'>('all');
  const [resultSearch, setResultSearch] = useState('');

  const loadDashboard = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const url = viewPanelistId
        ? `/api/panelist/dashboard?panelistId=${encodeURIComponent(viewPanelistId)}`
        : '/api/panelist/dashboard';
      const res = await apiGet<{
        surveys: Survey[];
        stats: PanelistStats;
        records: PanelistRecord[];
      }>(url, token);
      setSurveys(res.surveys || []);
      setStats(res.stats || emptyStats);
      setRecords(res.records || []);
    } catch (e: any) {
      addToast(e?.message || 'Failed to load panelist dashboard', 'error');
    } finally {
      setLoading(false);
    }
  }, [token, viewPanelistId, addToast]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard, activeTab]);

  useEffect(() => {
    const onFocus = () => {
      void loadDashboard();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [loadDashboard]);

  const handleLogout = async () => {
    await logout();
    navigate('/auth');
  };

  const chartData = useMemo(
    () => [
      { name: 'Completed', value: stats.completes, color: '#22C55E' },
      { name: 'Terminated', value: stats.terminates, color: '#F472B6' },
      { name: 'Quota Full', value: stats.quotaFull, color: '#FACC15' },
      { name: 'Security Term', value: stats.securityTerminated, color: '#64748B' },
    ],
    [stats]
  );

  const filteredSurveys = useMemo(() => {
    const q = surveySearch.trim().toLowerCase();
    if (!q) return surveys;
    return surveys.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        (s.description || '').toLowerCase().includes(q) ||
        (s.category || '').toLowerCase().includes(q)
    );
  }, [surveys, surveySearch]);

  const filteredRecords = useMemo(() => {
    const q = resultSearch.trim().toLowerCase();
    return records.filter((r) => {
      if (resultFilterStatus !== 'all' && String(r.status) !== resultFilterStatus) return false;
      if (q) {
        const matchTitle = (r.surveyTitle || '').toLowerCase().includes(q);
        const matchPid = (r.pid || '').toLowerCase().includes(q);
        const matchUid = (r.uid || '').toLowerCase().includes(q);
        const matchIp = (r.ipAddress || '').toLowerCase().includes(q);
        return matchTitle || matchPid || matchUid || matchIp;
      }
      return true;
    });
  }, [records, resultFilterStatus, resultSearch]);

  const renderStatusBadge = (status: number, statusText: string) => {
    switch (status) {
      case 1:
        return (
          <PlayfulBadge variant="green" size="sm">
            {statusText || 'Completed'}
          </PlayfulBadge>
        );
      case 2:
        return (
          <PlayfulBadge variant="pink" size="sm">
            {statusText || 'Terminated'}
          </PlayfulBadge>
        );
      case 3:
        return (
          <PlayfulBadge variant="yellow" size="sm">
            {statusText || 'Quota Full'}
          </PlayfulBadge>
        );
      case 4:
      default:
        return (
          <PlayfulBadge variant="lavender" size="sm">
            {statusText || 'Security Terminated'}
          </PlayfulBadge>
        );
    }
  };

  return (
    <div className="min-h-screen bg-cream relative flex flex-col">
      <DotGrid />

      {/* Top Navigation */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b-2 border-navy">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <BrandLogo />
            <PlayfulBadge variant="mint" size="sm" leftIcon={<UserCheck className="w-3 h-3" />}>
              PANELIST PORTAL
            </PlayfulBadge>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {user?.role === 'admin' && (
              <PlayfulButton
                variant="secondary"
                size="sm"
                onClick={() => navigate('/admin?tab=panelists')}
                leftIcon={<ArrowLeft className="w-4 h-4" />}
              >
                Back to Admin
              </PlayfulButton>
            )}
            <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-full bg-periwinkle border border-navy/20 text-xs font-outfit font-bold text-navy">
              <UserCheck className="w-3.5 h-3.5 text-emerald-700" />
              <span>{isAdminInspecting ? 'Inspecting Panelist' : user?.name}</span>
            </div>
            <PlayfulButton
              variant="secondary"
              size="sm"
              onClick={loadDashboard}
              leftIcon={<RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />}
            >
              Refresh
            </PlayfulButton>
            <PlayfulButton
              variant="outline"
              size="sm"
              onClick={handleLogout}
              leftIcon={<LogOut className="w-4 h-4" />}
            >
              Logout
            </PlayfulButton>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="relative z-10 flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Tabs + Title */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="font-outfit font-bold text-3xl text-navy">
              {isAdminInspecting ? 'Panelist Isolated Activity View' : `Welcome, ${user?.name || 'Panelist'}`}
            </h1>
            <p className="font-jakarta text-sm text-navy-light mt-1">
              Access your assigned surveys and review your personal completion results.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {[
              { id: 'overview', label: 'Overview', icon: LayoutDashboard },
              { id: 'surveys', label: `Assigned Surveys (${surveys.length})`, icon: ClipboardList },
              { id: 'results', label: `My Results (${records.length})`, icon: BarChart3 },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id as any)}
                  className={`flex items-center gap-2 px-4 py-2 rounded-xl border-2 border-navy font-outfit font-bold text-sm transition-all ${
                    active
                      ? 'bg-violet text-white shadow-hard-sm'
                      : 'bg-white text-navy hover:bg-periwinkle/60'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Summary KPI Strip (Zero Rewards Shown) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <PlayfulCard className="p-4 text-center">
            <ClipboardList className="w-4 h-4 text-violet mx-auto mb-1" />
            <p className="font-outfit font-bold text-2xl text-navy">{stats.assignedSurveyCount}</p>
            <p className="font-jakarta text-xs text-navy-light">Assigned Surveys</p>
          </PlayfulCard>
          <PlayfulCard className="p-4 text-center">
            <Activity className="w-4 h-4 text-navy mx-auto mb-1" />
            <p className="font-outfit font-bold text-2xl text-navy">{stats.totalAttempts}</p>
            <p className="font-jakarta text-xs text-navy-light">Total Attempts</p>
          </PlayfulCard>
          <PlayfulCard className="p-4 text-center">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 mx-auto mb-1" />
            <p className="font-outfit font-bold text-2xl text-emerald-600">{stats.completes}</p>
            <p className="font-jakarta text-xs text-navy-light">Completed</p>
          </PlayfulCard>
          <PlayfulCard className="p-4 text-center">
            <XCircle className="w-4 h-4 text-rose-500 mx-auto mb-1" />
            <p className="font-outfit font-bold text-2xl text-rose-600">{stats.terminates}</p>
            <p className="font-jakarta text-xs text-navy-light">Terminated</p>
          </PlayfulCard>
          <PlayfulCard className="p-4 text-center">
            <AlertTriangle className="w-4 h-4 text-amber-500 mx-auto mb-1" />
            <p className="font-outfit font-bold text-2xl text-amber-600">{stats.quotaFull}</p>
            <p className="font-jakarta text-xs text-navy-light">Quota Full</p>
          </PlayfulCard>
          <PlayfulCard className="p-4 text-center">
            <ShieldAlert className="w-4 h-4 text-slate-600 mx-auto mb-1" />
            <p className="font-outfit font-bold text-2xl text-navy">{stats.securityTerminated}</p>
            <p className="font-jakarta text-xs text-navy-light">Security Term</p>
          </PlayfulCard>
        </div>

        {/* OVERVIEW TAB */}
        {activeTab === 'overview' && (
          <div className="grid lg:grid-cols-3 gap-6">
            <PlayfulCard className="p-6 lg:col-span-2">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-outfit font-bold text-xl text-navy">
                  Assigned Surveys ({surveys.length})
                </h2>
                {surveys.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('surveys')}
                    className="font-outfit font-bold text-xs text-violet hover:underline"
                  >
                    View All
                  </button>
                )}
              </div>

              {loading ? (
                <div className="py-12 text-center font-jakarta text-navy-light">
                  Loading assigned surveys...
                </div>
              ) : surveys.length === 0 ? (
                <div className="py-12 text-center border-2 border-dashed border-navy/20 rounded-2xl">
                  <ClipboardList className="w-10 h-10 text-violet/40 mx-auto mb-2" />
                  <p className="font-outfit font-bold text-navy mb-1">No Assigned Surveys Yet</p>
                  <p className="font-jakarta text-sm text-navy-light">
                    Surveys assigned to Panelists by the Admin will appear here.
                  </p>
                </div>
              ) : (
                <div className="grid sm:grid-cols-2 gap-4">
                  {surveys.slice(0, 4).map((survey) => (
                    <div
                      key={survey.id}
                      className="p-4 rounded-2xl border-2 border-navy bg-white flex flex-col justify-between gap-3"
                    >
                      <div>
                        <div className="flex items-center gap-1.5 flex-wrap mb-2">
                          <PlayfulBadge variant="mint" size="sm">
                            Assigned Survey
                          </PlayfulBadge>
                          <PlayfulBadge variant="lavender" size="sm">
                            {survey.isExternal ? 'External' : 'Internal'}
                          </PlayfulBadge>
                        </div>
                        <h3 className="font-outfit font-bold text-base text-navy mb-1">
                          {survey.title}
                        </h3>
                        <p className="font-jakarta text-xs text-navy-light line-clamp-2">
                          {survey.description}
                        </p>
                      </div>

                      <div className="pt-2 border-t border-navy/10 flex items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-navy-light">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5" />
                            LOI: {getSurveyLoi(survey)}m
                          </span>
                          <span>IR: {getSurveyIr(survey)}%</span>
                          <span>Quota: {getSurveyQuotaText(survey)}</span>
                        </div>
                        <PlayfulButton
                          variant="primary"
                          size="sm"
                          onClick={() => setSelectedSurvey(survey)}
                          leftIcon={<Eye className="w-3.5 h-3.5" />}
                        >
                          Details
                        </PlayfulButton>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </PlayfulCard>

            <PlayfulCard className="p-6">
              <h2 className="font-outfit font-bold text-xl text-navy mb-4">My Outcomes</h2>
              <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#1E293B' }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#1E293B' }} />
                    <Tooltip />
                    <Bar dataKey="value" radius={[8, 8, 0, 0]}>
                      {chartData.map((entry, idx) => (
                        <Cell key={idx} fill={entry.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('results')}
                className="w-full mt-3 py-2 rounded-xl border-2 border-navy bg-periwinkle/60 hover:bg-violet hover:text-white font-outfit font-bold text-xs text-navy transition-colors"
              >
                Inspect All Completion Logs ({records.length})
              </button>
            </PlayfulCard>
          </div>
        )}

        {/* ASSIGNED SURVEYS TAB */}
        {activeTab === 'surveys' && (
          <PlayfulCard className="p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-outfit font-bold text-xl text-navy">
                  Assigned Panelist Surveys ({filteredSurveys.length})
                </h2>
                <p className="font-jakarta text-xs text-navy-light">
                  Only surveys explicitly assigned to Panelists appear here.
                </p>
              </div>
              <div className="relative w-full sm:w-72">
                <Search className="w-4 h-4 text-navy-light absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={surveySearch}
                  onChange={(e) => setSurveySearch(e.target.value)}
                  placeholder="Search surveys..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl border-2 border-navy bg-white font-jakarta text-sm text-navy focus:outline-none focus:shadow-[3px_3px_0_#7B61FF]"
                />
              </div>
            </div>

            {filteredSurveys.length === 0 ? (
              <div className="py-12 text-center border-2 border-dashed border-navy/20 rounded-2xl">
                <p className="font-outfit font-bold text-navy">No matching assigned surveys</p>
              </div>
            ) : (
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredSurveys.map((survey) => (
                  <div
                    key={survey.id}
                    className="p-5 rounded-2xl border-2 border-navy bg-white flex flex-col justify-between gap-4"
                  >
                    <div>
                      <div className="flex items-center gap-1.5 flex-wrap mb-2.5">
                        <PlayfulBadge variant="green" size="sm">
                          {survey.status}
                        </PlayfulBadge>
                        <PlayfulBadge variant="mint" size="sm">
                          Panelist Assigned
                        </PlayfulBadge>
                        {survey.allowedCountries && survey.allowedCountries.length > 0 && (
                          <PlayfulBadge variant="lavender" size="sm">
                            Geo: {survey.allowedCountries.join(', ')}
                          </PlayfulBadge>
                        )}
                      </div>
                      <h3 className="font-outfit font-bold text-lg text-navy mb-1.5">
                        {survey.title}
                      </h3>
                      <p className="font-jakarta text-sm text-navy-light line-clamp-3">
                        {survey.description}
                      </p>
                    </div>

                    <div className="space-y-3 pt-3 border-t border-navy/10">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-navy-light">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5" />
                          LOI: {getSurveyLoi(survey)}m
                        </span>
                        <span>IR: {getSurveyIr(survey)}%</span>
                        <span>Quota: {getSurveyQuotaText(survey)}</span>
                        <span className="uppercase">
                          {survey.category || 'General'} • {survey.difficulty}
                        </span>
                      </div>

                      <PlayfulButton
                        variant="primary"
                        size="sm"
                        className="w-full"
                        onClick={() => setSelectedSurvey(survey)}
                        leftIcon={<Eye className="w-4 h-4" />}
                      >
                        Details
                      </PlayfulButton>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </PlayfulCard>
        )}

        {/* MY RESULTS TAB */}
        {activeTab === 'results' && (
          <PlayfulCard className="p-6 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <h2 className="font-outfit font-bold text-xl text-navy">
                  My Completion & Attempt History ({filteredRecords.length})
                </h2>
                <p className="font-jakarta text-xs text-navy-light">
                  Strictly scoped to your Panelist ID. Other panelists' results are never visible here.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-4 h-4 text-navy-light absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={resultSearch}
                    onChange={(e) => setResultSearch(e.target.value)}
                    placeholder="Filter survey, PID, UID, IP..."
                    className="pl-9 pr-3 py-2 rounded-xl border-2 border-navy bg-white font-jakarta text-xs text-navy focus:outline-none"
                  />
                </div>
                <select
                  value={resultFilterStatus}
                  onChange={(e) => setResultFilterStatus(e.target.value as any)}
                  className="px-3 py-2 rounded-xl border-2 border-navy bg-white font-outfit font-bold text-xs text-navy"
                >
                  <option value="all">All Statuses</option>
                  <option value="1">Completed</option>
                  <option value="2">Terminated</option>
                  <option value="3">Quota Full</option>
                  <option value="4">Security Terminated</option>
                </select>
              </div>
            </div>

            {filteredRecords.length === 0 ? (
              <div className="py-12 text-center border-2 border-dashed border-navy/20 rounded-2xl">
                <Activity className="w-10 h-10 text-violet/40 mx-auto mb-2" />
                <p className="font-outfit font-bold text-navy mb-1">No Recorded Attempts Yet</p>
                <p className="font-jakarta text-sm text-navy-light">
                  Start an assigned survey to see your completed and redirect results here.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b-2 border-navy/15 text-xs font-outfit uppercase tracking-wider text-navy-light">
                      <th className="py-3 px-3">Survey</th>
                      <th className="py-3 px-3">PID</th>
                      <th className="py-3 px-3">UID</th>
                      <th className="py-3 px-3">Outcome</th>
                      <th className="py-3 px-3">IP Address</th>
                      <th className="py-3 px-3">Date & Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-navy/10 text-sm font-jakarta">
                    {filteredRecords.map((rec) => (
                      <tr key={rec.id} className="hover:bg-periwinkle/20">
                        <td className="py-3 px-3 font-semibold text-navy">{rec.surveyTitle}</td>
                        <td className="py-3 px-3 font-mono text-xs text-navy-light">{rec.pid}</td>
                        <td className="py-3 px-3 font-mono text-xs text-navy-light">{rec.uid || panelistUid || '-'}</td>
                        <td className="py-3 px-3">
                          {renderStatusBadge(rec.status, rec.statusText)}
                        </td>
                        <td className="py-3 px-3 font-mono text-xs text-navy-light">
                          {rec.ipAddress}
                        </td>
                        <td className="py-3 px-3 font-mono text-xs text-navy-light">
                          {rec.createdAt ? new Date(rec.createdAt).toLocaleString() : '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </PlayfulCard>
        )}
      </main>

      {/* Read-Only Survey Details Modal */}
      {selectedSurvey && (
        <div
          className="fixed inset-0 z-50 bg-navy/50 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setSelectedSurvey(null)}
        >
          <div
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white border-2 border-navy rounded-3xl shadow-hard p-6 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-3 pb-4 border-b-2 border-navy/10">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <PlayfulBadge variant="green" size="sm">
                    {selectedSurvey.status}
                  </PlayfulBadge>
                  <PlayfulBadge variant="mint" size="sm">
                    Panelist Assigned
                  </PlayfulBadge>
                  <PlayfulBadge variant="lavender" size="sm">
                    {selectedSurvey.isExternal ? 'External' : 'Internal'}
                  </PlayfulBadge>
                </div>
                <h2 className="font-outfit font-bold text-2xl text-navy">
                  {selectedSurvey.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedSurvey(null)}
                aria-label="Close modal"
                className="p-2 rounded-xl border-2 border-navy/20 text-navy hover:bg-periwinkle transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Key Survey Specs (Read-Only) */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="p-3 rounded-2xl border-2 border-navy/15 bg-periwinkle/40">
                <p className="font-outfit text-xs text-navy-light flex items-center gap-1 mb-1">
                  <Hash className="w-3.5 h-3.5 text-violet" />
                  PID
                </p>
                <p className="font-mono font-bold text-sm text-navy break-all">
                  {getSurveyPid(selectedSurvey)}
                </p>
              </div>
              <div className="p-3 rounded-2xl border-2 border-navy/15 bg-periwinkle/40">
                <p className="font-outfit text-xs text-navy-light flex items-center gap-1 mb-1">
                  <Globe className="w-3.5 h-3.5 text-violet" />
                  Country
                </p>
                <p className="font-mono font-bold text-sm text-navy">
                  {getSurveyCountry(selectedSurvey)}
                </p>
              </div>
              <div className="p-3 rounded-2xl border-2 border-navy/15 bg-periwinkle/40">
                <p className="font-outfit text-xs text-navy-light flex items-center gap-1 mb-1">
                  <Clock className="w-3.5 h-3.5 text-violet" />
                  Length of Interview (LOI)
                </p>
                <p className="font-mono font-bold text-sm text-navy">
                  {getSurveyLoi(selectedSurvey)} min
                </p>
              </div>
              <div className="p-3 rounded-2xl border-2 border-navy/15 bg-periwinkle/40">
                <p className="font-outfit text-xs text-navy-light flex items-center gap-1 mb-1">
                  <Percent className="w-3.5 h-3.5 text-violet" />
                  Incidence Ratio (IR)
                </p>
                <p className="font-mono font-bold text-sm text-navy">
                  {getSurveyIr(selectedSurvey)}%
                </p>
              </div>
              <div className="p-3 rounded-2xl border-2 border-navy/15 bg-periwinkle/40">
                <p className="font-outfit text-xs text-navy-light flex items-center gap-1 mb-1">
                  <Users className="w-3.5 h-3.5 text-violet" />
                  Survey Quota
                </p>
                <p className="font-mono font-bold text-sm text-navy">
                  {getSurveyQuotaText(selectedSurvey)}
                </p>
              </div>
              <div className="p-3 rounded-2xl border-2 border-navy/15 bg-periwinkle/40">
                <p className="font-outfit text-xs text-navy-light mb-1">Category & Difficulty</p>
                <p className="font-outfit font-bold text-sm text-navy capitalize">
                  {selectedSurvey.category || 'General'} • {selectedSurvey.difficulty}
                </p>
              </div>
            </div>

            {/* Description & Targeting Details */}
            <div className="p-4 rounded-2xl border-2 border-navy/15 bg-white space-y-3">
              <div>
                <p className="font-outfit font-bold text-xs uppercase tracking-wider text-navy-light mb-1">
                  Description
                </p>
                <p className="font-jakarta text-sm text-navy whitespace-pre-wrap">
                  {selectedSurvey.description}
                </p>
              </div>

              <div className="grid sm:grid-cols-2 gap-3 pt-3 border-t border-navy/10 text-xs font-jakarta">
                <div>
                  <span className="text-navy-light">Target Panel: </span>
                  <span className="font-semibold text-navy uppercase">
                    {selectedSurvey.targetPanel || 'all'}
                  </span>
                </div>
                {selectedSurvey.targetRole && (
                  <div>
                    <span className="text-navy-light">Target Role: </span>
                    <span className="font-semibold text-navy">{selectedSurvey.targetRole}</span>
                  </div>
                )}
                {selectedSurvey.targetIndustry && (
                  <div>
                    <span className="text-navy-light">Target Industry: </span>
                    <span className="font-semibold text-navy">{selectedSurvey.targetIndustry}</span>
                  </div>
                )}
                {selectedSurvey.targetEmploymentStatus && (
                  <div>
                    <span className="text-navy-light">Employment Status: </span>
                    <span className="font-semibold text-navy">
                      {selectedSurvey.targetEmploymentStatus}
                    </span>
                  </div>
                )}
                <div className="flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                  <span className="text-navy-light">IP Check: </span>
                  <span className="font-semibold text-navy">
                    {selectedSurvey.strictIpCheck !== false ? 'Enabled' : 'Disabled'}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                  <span className="text-navy-light">Unique UID Check: </span>
                  <span className="font-semibold text-navy">
                    {selectedSurvey.strictUidCheck !== false ? 'Enabled' : 'Disabled'}
                  </span>
                </div>
              </div>

              {selectedSurvey.preScreener && selectedSurvey.preScreener.length > 0 && (
                <div className="pt-3 border-t border-navy/10">
                  <p className="font-outfit font-bold text-xs uppercase tracking-wider text-navy-light mb-2">
                    Pre-Screener Questions ({selectedSurvey.preScreener.length})
                  </p>
                  <ul className="space-y-1 text-xs font-jakarta text-navy list-disc pl-4">
                    {selectedSurvey.preScreener.map((ps, idx) => (
                      <li key={ps.id || idx}>{ps.question}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {/* Fixed Panelist Tracking Link (Read-Only) */}
            {panelistUid && (
              <div className="p-4 rounded-2xl border-2 border-navy bg-periwinkle/50 space-y-2">
                <p className="font-outfit font-bold text-sm text-navy">
                  Fixed Survey Link (Add UID at end)
                </p>
                <div className="p-3 rounded-xl border-2 border-navy/20 bg-white font-mono text-xs text-navy break-all select-all">
                  {getFixedPanelistLink(selectedSurvey)}
                </div>
                <p className="font-jakarta text-[11px] text-navy-light">
                  This link is fixed for your Panelist ID. Append each respondent&apos;s ID after{' '}
                  <span className="font-mono font-bold text-navy">&amp;uid=</span> (just like vendor/panel links).
                </p>
              </div>
            )}

            {/* Read-only Copy Action Buttons */}
            <div className="flex flex-col sm:flex-row gap-3 pt-1">
              {panelistUid && (
                <PlayfulButton
                  variant="primary"
                  size="sm"
                  className="flex-1"
                  onClick={() =>
                    void copyToClipboard(
                      getFixedPanelistLink(selectedSurvey),
                      'Survey link copied! Append uid= before sharing.'
                    )
                  }
                  leftIcon={<Copy className="w-4 h-4" />}
                >
                  Copy Survey Link
                </PlayfulButton>
              )}
              <PlayfulButton
                variant="secondary"
                size="sm"
                className="flex-1"
                onClick={() => handleCopySurveyDetails(selectedSurvey)}
                leftIcon={<Copy className="w-4 h-4" />}
              >
                Copy Survey Details
              </PlayfulButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default PanelistDashboardPage;
