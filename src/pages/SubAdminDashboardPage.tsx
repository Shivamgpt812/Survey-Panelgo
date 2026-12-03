import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/useToast';
import { BrandLogo } from '@/components/brand/BrandLogo';
import {
  PlayfulCard,
  PlayfulButton,
  PlayfulInput,
  PlayfulBadge,
} from '@/components/ui/playful';
import {
  LayoutDashboard,
  Store,
  Link2,
  BarChart3,
  Plus,
  Trash2,
  Copy,
  RefreshCw,
  LogOut,
  Menu,
  X,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  ShieldAlert,
  ShieldCheck,
  Search,
  ExternalLink,
  ArrowLeft,
  Users,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { apiGet, apiPost, apiDelete } from '@/lib/api';
import CreateSurveyTab from '@/components/admin/CreateSurveyTab';
import type { Survey, Vendor } from '@/types';

type SubAdminTab = 'overview' | 'create' | 'vendors' | 'assign' | 'redirects';

interface VendorBreakdownItem {
  vendorId: string;
  vendorName: string;
  assignedCount: number;
  totalRedirects: number;
  completes: number;
  terminates: number;
  quotaFull: number;
  securityTerminated: number;
}

interface SubAdminRedirectLog {
  id: string;
  pid: string;
  uid: string;
  status: number;
  statusText: string;
  ipAddress: string;
  userAgent: string;
  vendorId: string;
  vendorName: string;
  surveyId: string;
  surveyTitle: string;
  createdAt: string;
}

interface SubAdminDashboardResponse {
  vendors: Vendor[];
  surveys: Survey[];
  stats: {
    totalVendors: number;
    totalAssignedSurveys: number;
    totalRedirects: number;
    completes: number;
    terminates: number;
    quotaFull: number;
    securityTerminated: number;
  };
  vendorBreakdown: VendorBreakdownItem[];
  logs: SubAdminRedirectLog[];
}

const getStatusBadgeVariant = (status: number): 'green' | 'pink' | 'yellow' | 'gray' => {
  if (status === 1) return 'green';
  if (status === 2) return 'pink';
  if (status === 3) return 'yellow';
  return 'gray';
};

const SubAdminDashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const subAdminIdParam = searchParams.get('subAdminId');
  const { user, token, logout, isAdmin } = useAuth();
  const { addToast } = useToast();

  const [activeTab, setActiveTab] = useState<SubAdminTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [loading, setLoading] = useState(true);

  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [surveys, setSurveys] = useState<Survey[]>([]);
  const [stats, setStats] = useState<SubAdminDashboardResponse['stats']>({
    totalVendors: 0,
    totalAssignedSurveys: 0,
    totalRedirects: 0,
    completes: 0,
    terminates: 0,
    quotaFull: 0,
    securityTerminated: 0,
  });
  const [vendorBreakdown, setVendorBreakdown] = useState<VendorBreakdownItem[]>([]);
  const [logs, setLogs] = useState<SubAdminRedirectLog[]>([]);

  // Add vendor form
  const [vendorForm, setVendorForm] = useState({
    name: '',
    complete: '',
    terminate: '',
    quotaFull: '',
    securityTerminated: '',
  });
  const [creatingVendor, setCreatingVendor] = useState(false);

  // Assign survey form
  const [selectedVendorId, setSelectedVendorId] = useState('');
  const [selectedSurveyId, setSelectedSurveyId] = useState('');
  const [assignPid, setAssignPid] = useState('');
  const [assigning, setAssigning] = useState(false);
  const [latestGeneratedLink, setLatestGeneratedLink] = useState('');

  // Redirect filters
  const [searchQuery, setSearchQuery] = useState('');
  const [vendorFilter, setVendorFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const qs = subAdminIdParam ? `?subAdminId=${encodeURIComponent(subAdminIdParam)}` : '';
      const data = await apiGet<SubAdminDashboardResponse>(`/api/sub-admin/dashboard${qs}`, token);
      setVendors(data.vendors || []);
      setSurveys(data.surveys || []);
      setStats(
        data.stats || {
          totalVendors: 0,
          totalAssignedSurveys: 0,
          totalRedirects: 0,
          completes: 0,
          terminates: 0,
          quotaFull: 0,
          securityTerminated: 0,
        }
      );
      setVendorBreakdown(data.vendorBreakdown || []);
      setLogs(data.logs || []);
    } catch (e: any) {
      addToast(e?.message || 'Failed to load sub-admin dashboard', 'error');
    } finally {
      setLoading(false);
    }
  }, [subAdminIdParam, token, addToast]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const buildVendorTrackingLink = (vendorId: string, surveyId: string, pid?: string) => {
    const cleanPid = (pid || '').trim();
    const pidQuery = cleanPid ? `&pid=${encodeURIComponent(cleanPid)}` : '';
    return `${window.location.origin}/survey/${surveyId}/precheck?vendor=${vendorId}${pidQuery}&uid=`;
  };

  const handleCreateVendor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      !vendorForm.name.trim() ||
      !vendorForm.complete.trim() ||
      !vendorForm.terminate.trim() ||
      !vendorForm.quotaFull.trim()
    ) {
      addToast('Please fill vendor name and Complete, Terminate, and Quota Full URLs.', 'warning');
      return;
    }

    setCreatingVendor(true);
    try {
      await apiPost<{ vendor: Vendor }>(
        '/api/vendors',
        {
          name: vendorForm.name.trim(),
          redirectLinks: {
            complete: vendorForm.complete.trim(),
            terminate: vendorForm.terminate.trim(),
            quotaFull: vendorForm.quotaFull.trim(),
            securityTerminated: vendorForm.securityTerminated.trim(),
          },
        },
        token
      );
      addToast(`Vendor "${vendorForm.name.trim()}" added!`, 'success');
      setVendorForm({
        name: '',
        complete: '',
        terminate: '',
        quotaFull: '',
        securityTerminated: '',
      });
      await loadDashboard();
    } catch (e: any) {
      addToast(e?.message || 'Failed to add vendor', 'error');
    } finally {
      setCreatingVendor(false);
    }
  };

  const handleDeleteVendor = async (vendor: Vendor) => {
    if (!confirm(`Delete vendor "${vendor.name}"?`)) return;
    try {
      await apiDelete(`/api/vendors/${vendor.id}`, token);
      addToast('Vendor deleted', 'success');
      await loadDashboard();
    } catch (e: any) {
      addToast(e?.message || 'Failed to delete vendor', 'error');
    }
  };

  const handleAssignSurvey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedVendorId || !selectedSurveyId) {
      addToast('Please select both a vendor and a survey.', 'warning');
      return;
    }
    setAssigning(true);
    try {
      await apiPost<{ vendor: Vendor }>(
        `/api/vendors/${selectedVendorId}/assign-survey`,
        {
          surveyId: selectedSurveyId,
          pid: assignPid.trim(),
        },
        token
      );
      const link = buildVendorTrackingLink(selectedVendorId, selectedSurveyId, assignPid);
      setLatestGeneratedLink(link);
      addToast('Survey assigned to vendor & link generated!', 'success');
      await loadDashboard();
    } catch (e: any) {
      addToast(e?.message || 'Failed to assign survey', 'error');
    } finally {
      setAssigning(false);
    }
  };

  const handleUnassignSurvey = async (vendorId: string, surveyId: string) => {
    try {
      await apiDelete(`/api/vendors/${vendorId}/assign-survey/${surveyId}`, token);
      addToast('Survey unassigned from vendor', 'info');
      await loadDashboard();
    } catch (e: any) {
      addToast(e?.message || 'Failed to unassign survey', 'error');
    }
  };

  const copyText = async (text: string, label = 'Copied to clipboard!') => {
    await navigator.clipboard.writeText(text);
    addToast(label, 'success');
  };

  const surveyMap = useMemo(() => {
    const map = new Map<string, Survey>();
    surveys.forEach((s) => map.set(s.id, s));
    return map;
  }, [surveys]);

  const breakdownMap = useMemo(() => {
    const map = new Map<string, VendorBreakdownItem>();
    vendorBreakdown.forEach((b) => map.set(b.vendorId, b));
    return map;
  }, [vendorBreakdown]);

  const assignmentsList = useMemo(() => {
    const rows: Array<{
      vendorId: string;
      vendorName: string;
      surveyId: string;
      surveyTitle: string;
      pid: string;
      assignedAt?: string;
      link: string;
      stats: { total: number; completes: number; terminates: number; quotaFull: number; security: number };
    }> = [];

    for (const v of vendors) {
      for (const a of v.assignedSurveys || []) {
        const survey = surveyMap.get(a.surveyId);
        const matchingLogs = logs.filter(
          (l) => l.vendorId === v.id && (!l.surveyId || l.surveyId === a.surveyId)
        );
        rows.push({
          vendorId: v.id,
          vendorName: v.name,
          surveyId: a.surveyId,
          surveyTitle: survey?.title || `Survey (${a.surveyId.slice(-6)})`,
          pid: a.pid || (survey as any)?.pid || '',
          assignedAt: a.assignedAt,
          link: buildVendorTrackingLink(v.id, a.surveyId, a.pid || (survey as any)?.pid),
          stats: {
            total: matchingLogs.length,
            completes: matchingLogs.filter((l) => l.status === 1).length,
            terminates: matchingLogs.filter((l) => l.status === 2).length,
            quotaFull: matchingLogs.filter((l) => l.status === 3).length,
            security: matchingLogs.filter((l) => l.status === 4).length,
          },
        });
      }
    }
    return rows;
  }, [vendors, surveyMap, logs]);

  const filteredLogs = useMemo(() => {
    return logs.filter((log) => {
      if (vendorFilter !== 'all' && log.vendorId !== vendorFilter) return false;
      if (statusFilter !== 'all' && String(log.status) !== statusFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const hay = `${log.pid} ${log.uid} ${log.vendorName} ${log.surveyTitle} ${log.ipAddress} ${log.statusText}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [logs, vendorFilter, statusFilter, searchQuery]);

  const filteredStatusCounts = useMemo(() => {
    return {
      total: filteredLogs.length,
      completes: filteredLogs.filter((l) => l.status === 1).length,
      terminates: filteredLogs.filter((l) => l.status === 2).length,
      quotaFull: filteredLogs.filter((l) => l.status === 3).length,
      securityTerminated: filteredLogs.filter((l) => l.status === 4).length,
    };
  }, [filteredLogs]);

  const handleLogout = () => {
    logout();
    navigate('/');
    addToast('Logged out successfully', 'info');
  };

  const navItems: Array<{ id: SubAdminTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'create', label: 'Create Survey', icon: Plus },
    { id: 'vendors', label: 'Vendors', icon: Store },
    { id: 'assign', label: 'Assign Surveys', icon: Link2 },
    { id: 'redirects', label: 'Redirects & Stats', icon: BarChart3 },
  ];

  return (
    <div className="min-h-screen bg-periwinkle flex flex-col">
      {/* Top Navbar */}
      <nav className="sticky top-0 z-40 bg-white border-b-2 border-navy">
        <div className="px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="lg:hidden p-2 rounded-lg text-navy hover:bg-periwinkle"
            >
              {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
            </button>
            <BrandLogo size="sm" />
            <PlayfulBadge variant="violet" size="sm">
              Sub-Admin Portal
            </PlayfulBadge>
          </div>

          <div className="flex items-center gap-3">
            {isAdmin() && (
              <PlayfulButton
                variant="secondary"
                size="sm"
                onClick={() => navigate('/admin?tab=sub-admins')}
                leftIcon={<ArrowLeft className="w-4 h-4" />}
              >
                Back to Admin
              </PlayfulButton>
            )}
            <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 bg-periwinkle rounded-xl border border-navy/20">
              <ShieldCheck className="w-4 h-4 text-violet" />
              <span className="font-jakarta text-sm font-medium text-navy">{user?.name}</span>
            </div>
            <PlayfulButton
              variant="secondary"
              size="sm"
              onClick={loadDashboard}
              leftIcon={<RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />}
            >
              <span className="hidden sm:inline">Refresh</span>
            </PlayfulButton>
            <PlayfulButton
              variant="danger"
              size="sm"
              onClick={handleLogout}
              leftIcon={<LogOut className="w-4 h-4" />}
            >
              <span className="hidden sm:inline">Logout</span>
            </PlayfulButton>
          </div>
        </div>
      </nav>

      <div className="flex-1 flex">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:block w-68 bg-white border-r-2 border-navy p-5 shrink-0">
          <div className="space-y-2">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl font-jakarta text-sm font-medium transition-all ${
                    activeTab === item.id
                      ? 'bg-violet text-white shadow-hard'
                      : 'text-navy hover:bg-periwinkle'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {item.label}
                </button>
              );
            })}
          </div>
        </aside>

        {/* Mobile Sidebar */}
        {mobileMenuOpen && (
          <div className="lg:hidden fixed inset-0 z-30 bg-navy/50" onClick={() => setMobileMenuOpen(false)}>
            <div className="w-64 h-full bg-white border-r-2 border-navy p-4" onClick={(e) => e.stopPropagation()}>
              <div className="space-y-2 mt-2">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      onClick={() => {
                        setActiveTab(item.id);
                        setMobileMenuOpen(false);
                      }}
                      className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl font-jakarta text-sm font-medium ${
                        activeTab === item.id ? 'bg-violet text-white shadow-hard' : 'text-navy hover:bg-periwinkle'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Main Content */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 overflow-y-auto">
          {subAdminIdParam && isAdmin() && (
            <div className="mb-6 p-3.5 rounded-xl bg-violet/10 border-2 border-violet/30 flex items-center justify-between">
              <span className="font-jakarta text-sm text-navy font-medium">
                Inspecting Sub-Admin ID: <span className="font-mono">{subAdminIdParam}</span>
              </span>
              <PlayfulButton size="sm" variant="secondary" onClick={() => navigate('/admin?tab=sub-admins')}>
                Return to Sub-Admins
              </PlayfulButton>
            </div>
          )}

          {/* OVERVIEW TAB */}
          {activeTab === 'overview' && (
            <div className="space-y-6">
              <div>
                <h1 className="font-outfit font-bold text-3xl text-navy mb-2">Sub-Admin Dashboard</h1>
                <p className="font-jakarta text-navy-light">
                  Manage your vendors, assign surveys, and track redirects by completion outcome.
                </p>
              </div>

              {/* KPI Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-4">
                <PlayfulCard className="p-4">
                  <span className="font-jakarta text-xs text-navy-light">Total Vendors</span>
                  <p className="font-outfit font-bold text-2xl text-navy mt-1">{stats.totalVendors}</p>
                </PlayfulCard>
                <PlayfulCard className="p-4">
                  <span className="font-jakarta text-xs text-navy-light">Assigned Surveys</span>
                  <p className="font-outfit font-bold text-2xl text-violet mt-1">{stats.totalAssignedSurveys}</p>
                </PlayfulCard>
                <PlayfulCard className="p-4">
                  <span className="font-jakarta text-xs text-navy-light">Total Redirects</span>
                  <p className="font-outfit font-bold text-2xl text-navy mt-1">{stats.totalRedirects}</p>
                </PlayfulCard>
                <PlayfulCard className="p-4 bg-green/5">
                  <span className="font-jakarta text-xs text-green font-semibold">Complete</span>
                  <p className="font-outfit font-bold text-2xl text-green mt-1">{stats.completes}</p>
                </PlayfulCard>
                <PlayfulCard className="p-4 bg-pink/5">
                  <span className="font-jakarta text-xs text-pink font-semibold">Terminate</span>
                  <p className="font-outfit font-bold text-2xl text-pink mt-1">{stats.terminates}</p>
                </PlayfulCard>
                <PlayfulCard className="p-4 bg-yellow/10">
                  <span className="font-jakarta text-xs text-navy font-semibold">Quota / Security</span>
                  <p className="font-outfit font-bold text-2xl text-navy mt-1">
                    {stats.quotaFull} <span className="text-sm text-navy-light font-normal">/ {stats.securityTerminated}</span>
                  </p>
                </PlayfulCard>
              </div>

              {/* Vendor Chart */}
              {vendorBreakdown.length > 0 && (
                <PlayfulCard className="p-6">
                  <h2 className="font-outfit font-bold text-xl text-navy mb-4">Redirects by Vendor</h2>
                  <div className="h-72 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={vendorBreakdown}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                        <XAxis dataKey="vendorName" tick={{ fill: '#1E293B', fontSize: 12 }} />
                        <YAxis allowDecimals={false} tick={{ fill: '#1E293B', fontSize: 12 }} />
                        <Tooltip />
                        <Legend />
                        <Bar dataKey="completes" name="Complete" fill="#22C55E" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="terminates" name="Terminate" fill="#EC4899" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="quotaFull" name="Quota Full" fill="#FACC15" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="securityTerminated" name="Security Terminated" fill="#64748B" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </PlayfulCard>
              )}

              {/* Vendor Breakdown Table */}
              <PlayfulCard className="p-6">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="font-outfit font-bold text-xl text-navy">Vendor Breakdown</h2>
                  <PlayfulButton size="sm" variant="primary" onClick={() => setActiveTab('vendors')} leftIcon={<Plus className="w-4 h-4" />}>
                    Add Vendor
                  </PlayfulButton>
                </div>

                {vendorBreakdown.length === 0 ? (
                  <p className="font-jakarta text-navy-light py-6 text-center">
                    No vendors added yet. Go to <strong>Vendors</strong> to add your first vendor.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full">
                      <thead>
                        <tr className="border-b-2 border-navy/10 text-left font-outfit font-semibold text-sm text-navy">
                          <th className="py-3 px-4">Vendor</th>
                          <th className="py-3 px-4">Assigned Surveys</th>
                          <th className="py-3 px-4">Total Redirects</th>
                          <th className="py-3 px-4 text-green">Complete</th>
                          <th className="py-3 px-4 text-pink">Terminate</th>
                          <th className="py-3 px-4 text-yellow">Quota Full</th>
                          <th className="py-3 px-4">Security Terminated</th>
                        </tr>
                      </thead>
                      <tbody>
                        {vendorBreakdown.map((row) => (
                          <tr key={row.vendorId} className="border-b border-navy/10 hover:bg-periwinkle/30 font-jakarta text-sm">
                            <td className="py-3 px-4 font-semibold text-navy">{row.vendorName}</td>
                            <td className="py-3 px-4 font-mono">{row.assignedCount}</td>
                            <td className="py-3 px-4 font-mono font-bold text-navy">{row.totalRedirects}</td>
                            <td className="py-3 px-4 font-mono font-semibold text-green">{row.completes}</td>
                            <td className="py-3 px-4 font-mono font-semibold text-pink">{row.terminates}</td>
                            <td className="py-3 px-4 font-mono font-semibold text-yellow">{row.quotaFull}</td>
                            <td className="py-3 px-4 font-mono font-semibold text-navy">{row.securityTerminated}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </PlayfulCard>
            </div>
          )}

          {/* VENDORS TAB */}
          {activeTab === 'vendors' && (
            <div className="space-y-6">
              <div>
                <h1 className="font-outfit font-bold text-3xl text-navy mb-2">Vendors</h1>
                <p className="font-jakarta text-navy-light">
                  View all vendors (including admin-added vendors) or add new ones with Complete, Terminate, Quota Full, and Security Terminated redirect URLs.
                </p>
              </div>

              <PlayfulCard className="p-6">
                <h2 className="font-outfit font-bold text-xl text-navy mb-4">Add New Vendor</h2>
                <form onSubmit={handleCreateVendor} className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="md:col-span-2">
                    <PlayfulInput
                      label="Vendor Name"
                      placeholder="e.g., Questiva Insights"
                      value={vendorForm.name}
                      onChange={(e) => setVendorForm((p) => ({ ...p, name: e.target.value }))}
                      required
                    />
                  </div>
                  <PlayfulInput
                    label="Complete Redirect URL"
                    placeholder="https://vendor.com/redirect?pid=[pid]&uid=[uid]&status=1"
                    value={vendorForm.complete}
                    onChange={(e) => setVendorForm((p) => ({ ...p, complete: e.target.value }))}
                    required
                  />
                  <PlayfulInput
                    label="Terminate Redirect URL"
                    placeholder="https://vendor.com/redirect?pid=[pid]&uid=[uid]&status=2"
                    value={vendorForm.terminate}
                    onChange={(e) => setVendorForm((p) => ({ ...p, terminate: e.target.value }))}
                    required
                  />
                  <PlayfulInput
                    label="Quota Full Redirect URL"
                    placeholder="https://vendor.com/redirect?pid=[pid]&uid=[uid]&status=3"
                    value={vendorForm.quotaFull}
                    onChange={(e) => setVendorForm((p) => ({ ...p, quotaFull: e.target.value }))}
                    required
                  />
                  <PlayfulInput
                    label="Security Terminated Redirect URL"
                    placeholder="https://vendor.com/redirect?pid=[pid]&uid=[uid]&status=4"
                    value={vendorForm.securityTerminated}
                    onChange={(e) => setVendorForm((p) => ({ ...p, securityTerminated: e.target.value }))}
                  />
                  <div className="md:col-span-2">
                    <PlayfulButton type="submit" variant="primary" isLoading={creatingVendor} leftIcon={<Plus className="w-4 h-4" />}>
                      Add Vendor
                    </PlayfulButton>
                  </div>
                </form>
              </PlayfulCard>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {vendors.length === 0 ? (
                  <PlayfulCard className="p-8 text-center md:col-span-2 lg:col-span-3">
                    <Store className="w-10 h-10 text-navy-light/50 mx-auto mb-2" />
                    <p className="font-jakarta text-navy-light">No vendors added yet.</p>
                  </PlayfulCard>
                ) : (
                  vendors.map((v) => {
                    const b = breakdownMap.get(v.id);
                    return (
                      <PlayfulCard key={v.id} className="p-5 space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <h3 className="font-outfit font-bold text-lg text-navy">{v.name}</h3>
                              <PlayfulBadge variant={v.createdBy === user?.id ? 'violet' : 'gray'} size="sm">
                                {v.createdBy === user?.id ? 'Added by You' : `By ${v.createdByName || 'Admin'}`}
                              </PlayfulBadge>
                            </div>
                            <p className="font-mono text-xs text-navy-light mt-1">
                              {v.assignedSurveys?.length || 0} assigned survey(s)
                            </p>
                          </div>
                          {(isAdmin() || v.createdBy === user?.id) && (
                            <button
                              onClick={() => handleDeleteVendor(v)}
                              className="p-2 rounded-lg text-pink hover:bg-pink/10"
                              title="Delete Vendor"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>

                        <div className="space-y-1.5 text-xs font-mono">
                          <div className="p-2 rounded-lg bg-green/10 truncate text-navy">
                            <span className="font-bold text-green">C:</span> {v.redirectLinks.complete}
                          </div>
                          <div className="p-2 rounded-lg bg-pink/10 truncate text-navy">
                            <span className="font-bold text-pink">T:</span> {v.redirectLinks.terminate}
                          </div>
                          <div className="p-2 rounded-lg bg-yellow/10 truncate text-navy">
                            <span className="font-bold text-yellow">Q:</span> {v.redirectLinks.quotaFull}
                          </div>
                          {v.redirectLinks.securityTerminated && (
                            <div className="p-2 rounded-lg bg-slate-100 truncate text-navy">
                              <span className="font-bold text-slate-600">S:</span> {v.redirectLinks.securityTerminated}
                            </div>
                          )}
                        </div>

                        <div className="grid grid-cols-4 gap-2 pt-2 border-t border-navy/10 text-center">
                          <div>
                            <p className="font-mono font-bold text-xs text-green">{b?.completes || 0}</p>
                            <p className="text-[10px] text-navy-light">Comp</p>
                          </div>
                          <div>
                            <p className="font-mono font-bold text-xs text-pink">{b?.terminates || 0}</p>
                            <p className="text-[10px] text-navy-light">Term</p>
                          </div>
                          <div>
                            <p className="font-mono font-bold text-xs text-yellow">{b?.quotaFull || 0}</p>
                            <p className="text-[10px] text-navy-light">Quota</p>
                          </div>
                          <div>
                            <p className="font-mono font-bold text-xs text-navy">{b?.securityTerminated || 0}</p>
                            <p className="text-[10px] text-navy-light">Sec</p>
                          </div>
                        </div>
                      </PlayfulCard>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* ASSIGN SURVEYS TAB */}
          {activeTab === 'assign' && (
            <div className="space-y-6">
              <div>
                <h1 className="font-outfit font-bold text-3xl text-navy mb-2">Assign Surveys & Generate Links</h1>
                <p className="font-jakarta text-navy-light">
                  Assign surveys to your vendors and share their tracking links.
                </p>
              </div>

              <PlayfulCard className="p-6">
                <h2 className="font-outfit font-bold text-xl text-navy mb-4">Assign Survey to Vendor</h2>
                <form onSubmit={handleAssignSurvey} className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block font-jakarta text-sm font-semibold text-navy mb-1.5">
                      Select Vendor
                    </label>
                    <select
                      value={selectedVendorId}
                      onChange={(e) => setSelectedVendorId(e.target.value)}
                      required
                      className="w-full px-4 py-2.5 bg-white border-2 border-navy rounded-xl font-jakarta text-navy focus:outline-none focus:ring-2 focus:ring-violet"
                    >
                      <option value="">Choose vendor...</option>
                      {vendors.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block font-jakarta text-sm font-semibold text-navy mb-1.5">
                      Select Survey
                    </label>
                    <select
                      value={selectedSurveyId}
                      onChange={(e) => setSelectedSurveyId(e.target.value)}
                      required
                      className="w-full px-4 py-2.5 bg-white border-2 border-navy rounded-xl font-jakarta text-navy focus:outline-none focus:ring-2 focus:ring-violet"
                    >
                      <option value="">Choose active survey...</option>
                      {surveys.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.title} {s.visibility === 'vendors_only' ? '• Vendors Only' : `(${s.pointsReward} pts) • All Users`}{s.allowedCountries?.length ? ` • Geo: ${s.allowedCountries.join(',')}` : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  <PlayfulInput
                    label="PID (Optional)"
                    placeholder="e.g., XXXX1"
                    value={assignPid}
                    onChange={(e) => setAssignPid(e.target.value)}
                  />

                  <div className="md:col-span-3">
                    <PlayfulButton type="submit" variant="primary" isLoading={assigning} leftIcon={<Link2 className="w-4 h-4" />}>
                      Assign Survey & Generate Link
                    </PlayfulButton>
                  </div>
                </form>

                {latestGeneratedLink && (
                  <div className="mt-5 p-4 bg-periwinkle rounded-xl border-2 border-navy">
                    <p className="font-jakarta text-xs font-semibold text-navy mb-2">Latest Generated Vendor Link:</p>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        readOnly
                        value={latestGeneratedLink}
                        className="flex-1 px-3 py-2 bg-white border border-navy/25 rounded-lg font-mono text-xs text-navy"
                      />
                      <PlayfulButton
                        type="button"
                        size="sm"
                        variant="yellow"
                        onClick={() => copyText(latestGeneratedLink, 'Vendor tracking link copied!')}
                        leftIcon={<Copy className="w-4 h-4" />}
                      >
                        Copy Link
                      </PlayfulButton>
                    </div>
                  </div>
                )}
              </PlayfulCard>

              {/* Assigned Surveys Table */}
              <PlayfulCard className="p-6">
                <h2 className="font-outfit font-bold text-xl text-navy mb-4">
                  Assigned Surveys ({assignmentsList.length})
                </h2>

                {assignmentsList.length === 0 ? (
                  <p className="font-jakarta text-navy-light py-6 text-center">
                    No surveys assigned yet. Use the form above to assign a survey to a vendor.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full">
                      <thead>
                        <tr className="border-b-2 border-navy/10 text-left font-outfit font-semibold text-sm text-navy">
                          <th className="py-3 px-4">Vendor</th>
                          <th className="py-3 px-4">Survey</th>
                          <th className="py-3 px-4">PID</th>
                          <th className="py-3 px-4">Tracking Link</th>
                          <th className="py-3 px-4">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {assignmentsList.map((row) => (
                          <tr key={`${row.vendorId}-${row.surveyId}`} className="border-b border-navy/10 hover:bg-periwinkle/30 font-jakarta text-sm">
                            <td className="py-3 px-4 font-semibold text-navy">{row.vendorName}</td>
                            <td className="py-3 px-4 text-navy">{row.surveyTitle}</td>
                            <td className="py-3 px-4 font-mono text-xs">{row.pid || '-'}</td>
                            <td className="py-3 px-4 font-mono text-xs max-w-xs truncate text-navy-light">
                              {row.link}
                            </td>
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-2">
                                <PlayfulButton
                                  size="sm"
                                  variant="secondary"
                                  onClick={() => copyText(row.link, 'Tracking link copied!')}
                                  leftIcon={<Copy className="w-3.5 h-3.5" />}
                                >
                                  Copy
                                </PlayfulButton>
                                <button
                                  type="button"
                                  onClick={() => window.open(`${row.link}TEST_${Date.now()}`, '_blank')}
                                  title="Test Link"
                                  className="p-2 rounded-lg text-violet hover:bg-violet/10"
                                >
                                  <ExternalLink className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleUnassignSurvey(row.vendorId, row.surveyId)}
                                  title="Unassign Survey"
                                  className="p-2 rounded-lg text-pink hover:bg-pink/10"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </PlayfulCard>
            </div>
          )}

          {/* REDIRECTS & ANALYTICS TAB */}
          {activeTab === 'redirects' && (
            <div className="space-y-6">
              <div>
                <h1 className="font-outfit font-bold text-3xl text-navy mb-2">Vendor Redirects & Analytics</h1>
                <p className="font-jakarta text-navy-light">
                  Inspect live redirects coming from your vendors across Complete, Terminate, Quota Full, and Security Terminated.
                </p>
              </div>

              {/* Filters */}
              <PlayfulCard className="p-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div className="relative">
                    <Search className="w-4 h-4 text-navy-light absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      placeholder="Search PID, UID, vendor, IP..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="w-full pl-10 pr-4 py-2.5 bg-white border-2 border-navy/20 rounded-xl font-jakarta text-sm text-navy focus:outline-none focus:border-violet"
                    />
                  </div>
                  <select
                    value={vendorFilter}
                    onChange={(e) => setVendorFilter(e.target.value)}
                    className="w-full px-4 py-2.5 bg-white border-2 border-navy/20 rounded-xl font-jakarta text-sm text-navy focus:outline-none focus:border-violet"
                  >
                    <option value="all">All Vendors</option>
                    {vendors.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="w-full px-4 py-2.5 bg-white border-2 border-navy/20 rounded-xl font-jakarta text-sm text-navy focus:outline-none focus:border-violet"
                  >
                    <option value="all">All Statuses</option>
                    <option value="1">Completed (1)</option>
                    <option value="2">Terminated (2)</option>
                    <option value="3">Quota Full (3)</option>
                    <option value="4">Security Terminated (4)</option>
                  </select>
                </div>
              </PlayfulCard>

              {/* Filtered Status Summary */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <PlayfulCard className="p-4 text-center">
                  <Users className="w-4 h-4 text-navy mx-auto mb-1" />
                  <p className="font-mono font-bold text-xl text-navy">{filteredStatusCounts.total}</p>
                  <p className="font-jakarta text-xs text-navy-light">Total</p>
                </PlayfulCard>
                <PlayfulCard className="p-4 text-center">
                  <CheckCircle2 className="w-4 h-4 text-green mx-auto mb-1" />
                  <p className="font-mono font-bold text-xl text-green">{filteredStatusCounts.completes}</p>
                  <p className="font-jakarta text-xs text-navy-light">Complete</p>
                </PlayfulCard>
                <PlayfulCard className="p-4 text-center">
                  <XCircle className="w-4 h-4 text-pink mx-auto mb-1" />
                  <p className="font-mono font-bold text-xl text-pink">{filteredStatusCounts.terminates}</p>
                  <p className="font-jakarta text-xs text-navy-light">Terminate</p>
                </PlayfulCard>
                <PlayfulCard className="p-4 text-center">
                  <AlertTriangle className="w-4 h-4 text-yellow mx-auto mb-1" />
                  <p className="font-mono font-bold text-xl text-yellow">{filteredStatusCounts.quotaFull}</p>
                  <p className="font-jakarta text-xs text-navy-light">Quota Full</p>
                </PlayfulCard>
                <PlayfulCard className="p-4 text-center">
                  <ShieldAlert className="w-4 h-4 text-navy mx-auto mb-1" />
                  <p className="font-mono font-bold text-xl text-navy">{filteredStatusCounts.securityTerminated}</p>
                  <p className="font-jakarta text-xs text-navy-light">Security Term</p>
                </PlayfulCard>
              </div>

              {/* Redirect Logs Table */}
              <PlayfulCard className="p-6">
                {filteredLogs.length === 0 ? (
                  <p className="font-jakarta text-navy-light py-8 text-center">
                    No vendor redirect logs match your filter criteria yet.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full">
                      <thead>
                        <tr className="border-b-2 border-navy/10 text-left font-outfit font-semibold text-sm text-navy">
                          <th className="py-3 px-4">Time</th>
                          <th className="py-3 px-4">Vendor</th>
                          <th className="py-3 px-4">Survey</th>
                          <th className="py-3 px-4">PID</th>
                          <th className="py-3 px-4">UID</th>
                          <th className="py-3 px-4">Status</th>
                          <th className="py-3 px-4">IP Address</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredLogs.map((log) => (
                          <tr key={log.id} className="border-b border-navy/10 hover:bg-periwinkle/30 font-jakarta text-sm">
                            <td className="py-3 px-4 font-mono text-xs text-navy-light whitespace-nowrap">
                              {new Date(log.createdAt).toLocaleString()}
                            </td>
                            <td className="py-3 px-4 font-semibold text-navy">{log.vendorName}</td>
                            <td className="py-3 px-4 text-navy">{log.surveyTitle || '-'}</td>
                            <td className="py-3 px-4 font-mono text-xs">{log.pid}</td>
                            <td className="py-3 px-4 font-mono text-xs">{log.uid}</td>
                            <td className="py-3 px-4">
                              <PlayfulBadge variant={getStatusBadgeVariant(log.status)} size="sm">
                                {log.statusText}
                              </PlayfulBadge>
                            </td>
                            <td className="py-3 px-4 font-mono text-xs text-navy-light">{log.ipAddress}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </PlayfulCard>
            </div>
          )}

          {/* CREATE SURVEY TAB */}
          {activeTab === 'create' && (
            <CreateSurveyTab
              onCreated={async (createdSurvey) => {
                await loadDashboard();
                if (createdSurvey?.status === 'active') {
                  setSelectedSurveyId(createdSurvey.id);
                  setActiveTab('assign');
                } else {
                  setActiveTab('overview');
                }
              }}
              onCancel={() => setActiveTab('overview')}
            />
          )}
        </main>
      </div>
    </div>
  );
};

export default SubAdminDashboardPage;
