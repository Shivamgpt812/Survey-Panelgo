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
  Play,
  ExternalLink,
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
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/useToast';
import type { PanelistStats, Survey } from '@/types';

interface PanelistRecord {
  id: string;
  surveyId: string;
  surveyTitle: string;
  pid: string;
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
  const getSurveyStartUrl = (survey: Survey) =>
    `/survey/${survey.id}/precheck${survey.isExternal && panelistUid ? `?uid=${encodeURIComponent(panelistUid)}` : ''}`;

  const [activeTab, setActiveTab] = useState<'overview' | 'surveys' | 'results'>('overview');
  const [surveys, setSurveys] = useState<Survey[]>([]);
  const [stats, setStats] = useState<PanelistStats>(emptyStats);
  const [records, setRecords] = useState<PanelistRecord[]>([]);
  const [loading, setLoading] = useState(true);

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
    loadDashboard();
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
        const matchIp = (r.ipAddress || '').toLowerCase().includes(q);
        return matchTitle || matchPid || matchIp;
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
                        <span className="inline-flex items-center gap-1 font-mono text-xs text-navy-light">
                          <Clock className="w-3.5 h-3.5" />
                          {survey.timeEstimate}m
                        </span>
                        <PlayfulButton
                          variant="primary"
                          size="sm"
                          onClick={() => navigate(getSurveyStartUrl(survey))}
                          leftIcon={
                            survey.isExternal ? (
                              <ExternalLink className="w-3.5 h-3.5" />
                            ) : (
                              <Play className="w-3.5 h-3.5" />
                            )
                          }
                        >
                          Start Survey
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
                      <div className="flex items-center justify-between text-xs font-mono text-navy-light">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5" />
                          Est. {survey.timeEstimate} min
                        </span>
                        <span className="uppercase">
                          {survey.category || 'General'} • {survey.difficulty}
                        </span>
                      </div>

                      <PlayfulButton
                        variant="primary"
                        size="sm"
                        className="w-full"
                        onClick={() => navigate(getSurveyStartUrl(survey))}
                        leftIcon={
                          survey.isExternal ? (
                            <ExternalLink className="w-4 h-4" />
                          ) : (
                            <Play className="w-4 h-4" />
                          )
                        }
                      >
                        Start Survey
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
                    placeholder="Filter survey, PID, IP..."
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
    </div>
  );
};

export default PanelistDashboardPage;
