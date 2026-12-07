import React, { useState, useEffect, useCallback } from 'react';
import {
  UserPlus,
  UserCheck,
  Activity,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  ShieldAlert,
  Trash2,
  RefreshCw,
  Eye,
  EyeOff,
  ExternalLink,
  Power,
  Mail,
  Phone,
  ClipboardList,
} from 'lucide-react';
import {
  PlayfulCard,
  PlayfulButton,
  PlayfulInput,
  PlayfulBadge,
} from '@/components/ui/playful';
import { apiGet, apiPost, apiPatch, apiDelete } from '@/lib/api';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/useToast';
import type { PanelistAccount, Survey } from '@/types';

const PanelistsTab: React.FC = () => {
  const { token } = useAuth();
  const { addToast } = useToast();

  const [panelists, setPanelists] = useState<PanelistAccount[]>([]);
  const [panelistSurveyCount, setPanelistSurveyCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const [form, setForm] = useState({
    name: '',
    email: '',
    phone: '',
    password: '',
  });

  const loadPanelists = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await apiGet<{ panelists: PanelistAccount[]; surveys: Survey[] }>(
        '/api/panelists',
        token
      );
      setPanelists(res.panelists || []);
      const assignedCount = (res.surveys || []).filter((s) => s.visibility === 'panelist_only').length;
      setPanelistSurveyCount(assignedCount);
    } catch (e: any) {
      addToast(e?.message || 'Failed to load panelists', 'error');
    } finally {
      setLoading(false);
    }
  }, [token, addToast]);

  useEffect(() => {
    loadPanelists();
  }, [loadPanelists]);

  const handleCreatePanelist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim() || !form.email.trim() || form.password.length < 6) {
      addToast('Please enter name, email, and a password of at least 6 characters.', 'warning');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiPost<{ panelist: PanelistAccount }>(
        '/api/panelists',
        {
          name: form.name.trim(),
          email: form.email.trim(),
          phone: form.phone.trim(),
          password: form.password,
        },
        token
      );
      addToast(
        `Panelist ID "${res.panelist.name}" created! They can log in via /auth.`,
        'success'
      );
      setForm({ name: '', email: '', phone: '', password: '' });
      await loadPanelists();
    } catch (e: any) {
      addToast(e?.message || 'Failed to create panelist', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = async (panelist: PanelistAccount) => {
    const nextActive = panelist.isActive === false;
    try {
      await apiPatch(`/api/panelists/${panelist.id}`, { isActive: nextActive }, token);
      setPanelists((prev) =>
        prev.map((p) => (p.id === panelist.id ? { ...p, isActive: nextActive } : p))
      );
      addToast(
        `${panelist.name} is now ${nextActive ? 'active' : 'suspended'}.`,
        nextActive ? 'success' : 'info'
      );
    } catch (e: any) {
      addToast(e?.message || 'Failed to update status', 'error');
    }
  };

  const handleDeletePanelist = async (panelist: PanelistAccount) => {
    if (!confirm(`Delete Panelist "${panelist.name}"? Their logged completion history will remain.`)) {
      return;
    }
    try {
      await apiDelete(`/api/panelists/${panelist.id}`, token);
      setPanelists((prev) => prev.filter((p) => p.id !== panelist.id));
      addToast('Panelist ID removed', 'success');
    } catch (e: any) {
      addToast(e?.message || 'Failed to delete panelist', 'error');
    }
  };

  const generatePassword = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$';
    let pwd = '';
    for (let i = 0; i < 10; i++) {
      pwd += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    setForm((prev) => ({ ...prev, password: pwd }));
    setShowPassword(true);
  };

  const totalAttempts = panelists.reduce((sum, p) => sum + (p.stats?.totalAttempts || 0), 0);
  const totalCompletes = panelists.reduce((sum, p) => sum + (p.stats?.completes || 0), 0);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-outfit font-bold text-3xl text-navy mb-2">Panelists</h1>
          <p className="font-jakarta text-navy-light">
            Create Panelist IDs so panelists can access surveys assigned to Panelist visibility and track only their own results.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <PlayfulButton
            variant="secondary"
            size="sm"
            onClick={loadPanelists}
            leftIcon={<RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />}
          >
            Refresh
          </PlayfulButton>
        </div>
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <PlayfulCard className="p-4">
          <div className="flex items-center justify-between mb-1">
            <span className="font-jakarta text-xs text-navy-light">Total Panelist IDs</span>
            <UserCheck className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="font-outfit font-bold text-2xl text-navy">{panelists.length}</p>
        </PlayfulCard>
        <PlayfulCard className="p-4">
          <div className="flex items-center justify-between mb-1">
            <span className="font-jakarta text-xs text-navy-light">Panelist Surveys</span>
            <ClipboardList className="w-4 h-4 text-violet" />
          </div>
          <p className="font-outfit font-bold text-2xl text-navy">{panelistSurveyCount}</p>
        </PlayfulCard>
        <PlayfulCard className="p-4">
          <div className="flex items-center justify-between mb-1">
            <span className="font-jakarta text-xs text-navy-light">Total Attempts</span>
            <Activity className="w-4 h-4 text-navy" />
          </div>
          <p className="font-outfit font-bold text-2xl text-navy">{totalAttempts}</p>
        </PlayfulCard>
        <PlayfulCard className="p-4">
          <div className="flex items-center justify-between mb-1">
            <span className="font-jakarta text-xs text-navy-light">Completes</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="font-outfit font-bold text-2xl text-emerald-600">{totalCompletes}</p>
        </PlayfulCard>
      </div>

      {/* Create Panelist ID Form (Matches Sub-Admins layout cleanly) */}
      <PlayfulCard className="p-6">
        <div className="flex items-center gap-2 mb-4">
          <UserPlus className="w-5 h-5 text-violet" />
          <h2 className="font-outfit font-bold text-xl text-navy">Create New Panelist ID</h2>
        </div>

        <form onSubmit={handleCreatePanelist} autoComplete="off" className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <PlayfulInput
            label="Full Name"
            name="panelist_name"
            autoComplete="off"
            placeholder="e.g., Riya Sharma"
            value={form.name}
            onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
            required
          />
          <PlayfulInput
            label="Email Address"
            type="email"
            name="panelist_email"
            autoComplete="off"
            placeholder="e.g., panelist@company.com"
            value={form.email}
            onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
            required
          />
          <PlayfulInput
            label="Phone (Optional)"
            type="tel"
            name="panelist_phone"
            autoComplete="off"
            placeholder="e.g., +91 9876543210"
            value={form.phone}
            onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
          />
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="font-jakarta text-sm font-semibold text-navy">
                Password
              </label>
              <button
                type="button"
                onClick={generatePassword}
                className="font-jakarta text-xs font-semibold text-violet hover:underline"
              >
                Generate Password
              </button>
            </div>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                name="panelist_password"
                autoComplete="new-password"
                placeholder="Min 6 characters"
                value={form.password}
                onChange={(e) => setForm((p) => ({ ...p, password: e.target.value }))}
                required
                minLength={6}
                className="w-full px-4 py-2.5 pr-10 bg-white border-2 border-navy rounded-xl font-jakarta text-navy focus:outline-none focus:ring-2 focus:ring-violet"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-navy-light hover:text-navy"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="md:col-span-2 flex flex-wrap items-center justify-between gap-3 pt-2">
            <p className="font-jakarta text-xs text-navy-light">
              Panelists log in at <span className="font-mono text-navy font-semibold">/auth</span> and see all surveys marked as{' '}
              <span className="font-mono text-emerald-700 font-semibold">Panelist</span> on{' '}
              <span className="font-mono text-violet font-semibold">/panelist</span> (without rewards).
            </p>
            <PlayfulButton
              type="submit"
              variant="primary"
              isLoading={submitting}
              leftIcon={<UserPlus className="w-4 h-4" />}
            >
              Create Panelist
            </PlayfulButton>
          </div>
        </form>
      </PlayfulCard>

      {/* Panelists List */}
      <PlayfulCard className="p-6">
        <h2 className="font-outfit font-bold text-xl text-navy mb-4">
          All Panelists ({panelists.length})
        </h2>

        {loading ? (
          <div className="py-10 text-center font-jakarta text-navy-light">Loading panelists...</div>
        ) : panelists.length === 0 ? (
          <div className="py-10 text-center">
            <UserCheck className="w-10 h-10 text-navy-light/50 mx-auto mb-2" />
            <p className="font-jakarta text-navy-light">No panelists created yet. Create one above.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {panelists.map((p) => {
              const isActive = p.isActive !== false;
              const stats = p.stats || {
                assignedSurveyCount: 0,
                totalAttempts: 0,
                completes: 0,
                terminates: 0,
                quotaFull: 0,
                securityTerminated: 0,
              };

              return (
                <div
                  key={p.id}
                  className="p-4 rounded-xl border-2 border-navy/15 bg-white hover:border-violet/40 transition-colors space-y-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="font-outfit font-bold text-lg text-navy">{p.name}</h3>
                        <PlayfulBadge variant={isActive ? 'green' : 'pink'} size="sm">
                          {isActive ? 'Active' : 'Suspended'}
                        </PlayfulBadge>
                      </div>
                      <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-3 mt-1 text-xs font-jakarta text-navy-light">
                        <span className="flex items-center gap-1">
                          <Mail className="w-3.5 h-3.5" />
                          {p.email}
                        </span>
                        {p.phone && (
                          <span className="flex items-center gap-1">
                            <Phone className="w-3.5 h-3.5" />
                            {p.phone}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => window.open(`/panelist?panelistId=${p.id}`, '_blank')}
                        title="Open Panelist Dashboard"
                        className="p-2 rounded-lg text-violet hover:bg-violet/10 transition-colors"
                      >
                        <ExternalLink className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleActive(p)}
                        title={isActive ? 'Suspend Panelist' : 'Activate Panelist'}
                        className={`p-2 rounded-lg transition-colors ${
                          isActive
                            ? 'text-amber-600 hover:bg-amber-100'
                            : 'text-emerald-600 hover:bg-emerald-100'
                        }`}
                      >
                        <Power className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeletePanelist(p)}
                        title="Delete Panelist"
                        className="p-2 rounded-lg text-rose-500 hover:bg-rose-50 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Performance Stats */}
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 pt-3 border-t border-navy/10 text-center">
                    <div className="p-2 rounded-lg bg-periwinkle/60">
                      <p className="font-mono font-bold text-sm text-navy">{stats.assignedSurveyCount}</p>
                      <p className="font-jakarta text-[11px] text-navy-light">Assigned</p>
                    </div>
                    <div className="p-2 rounded-lg bg-periwinkle/60">
                      <p className="font-mono font-bold text-sm text-navy">{stats.totalAttempts}</p>
                      <p className="font-jakarta text-[11px] text-navy-light">Attempts</p>
                    </div>
                    <div className="p-2 rounded-lg bg-green/30">
                      <p className="font-mono font-bold text-sm text-emerald-700 flex items-center justify-center gap-1">
                        <CheckCircle2 className="w-3 h-3" />
                        {stats.completes}
                      </p>
                      <p className="font-jakarta text-[11px] text-navy-light">Complete</p>
                    </div>
                    <div className="p-2 rounded-lg bg-pink/30">
                      <p className="font-mono font-bold text-sm text-rose-600 flex items-center justify-center gap-1">
                        <XCircle className="w-3 h-3" />
                        {stats.terminates}
                      </p>
                      <p className="font-jakarta text-[11px] text-navy-light">Terminate</p>
                    </div>
                    <div className="p-2 rounded-lg bg-yellow/40">
                      <p className="font-mono font-bold text-sm text-amber-700 flex items-center justify-center gap-1">
                        <AlertTriangle className="w-3 h-3" />
                        {stats.quotaFull}
                      </p>
                      <p className="font-jakarta text-[11px] text-navy-light">Quota</p>
                    </div>
                    <div className="p-2 rounded-lg bg-slate-100">
                      <p className="font-mono font-bold text-sm text-navy flex items-center justify-center gap-1">
                        <ShieldAlert className="w-3 h-3" />
                        {stats.securityTerminated}
                      </p>
                      <p className="font-jakarta text-[11px] text-navy-light">Security</p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </PlayfulCard>
    </div>
  );
};

export default PanelistsTab;
