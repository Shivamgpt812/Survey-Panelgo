import React, { useState, useEffect, useCallback } from 'react';
import {
  UserPlus,
  UserCheck,
  Users,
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
  Copy,
  ClipboardList,
  Link2,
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

interface PanelistsTabProps {
  onSurveysChanged?: () => void | Promise<void>;
}

const PanelistsTab: React.FC<PanelistsTabProps> = ({ onSurveysChanged }) => {
  const { token } = useAuth();
  const { addToast } = useToast();

  const [panelists, setPanelists] = useState<PanelistAccount[]>([]);
  const [surveys, setSurveys] = useState<Survey[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const [form, setForm] = useState({
    name: '',
    email: '',
    phone: '',
    password: '',
  });

  const [selectedSurveyId, setSelectedSurveyId] = useState('');
  const [targetMode, setTargetMode] = useState<'all' | 'specific'>('all');
  const [selectedPanelistIds, setSelectedPanelistIds] = useState<string[]>([]);

  const loadPanelists = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await apiGet<{ panelists: PanelistAccount[]; surveys: Survey[] }>(
        '/api/panelists',
        token
      );
      setPanelists(res.panelists || []);
      const fetchedSurveys = res.surveys || [];
      setSurveys(fetchedSurveys);
      if (fetchedSurveys.length > 0 && !selectedSurveyId) {
        setSelectedSurveyId(fetchedSurveys[0].id);
      }
    } catch (e: any) {
      addToast(e?.message || 'Failed to load panelists', 'error');
    } finally {
      setLoading(false);
    }
  }, [token, addToast, selectedSurveyId]);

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

  const handleAssignSurvey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSurveyId) {
      addToast('Please select a survey to assign.', 'warning');
      return;
    }
    if (targetMode === 'specific' && selectedPanelistIds.length === 0) {
      addToast('Select at least one panelist or choose All Panelists.', 'warning');
      return;
    }

    setAssigning(true);
    try {
      await apiPost(
        '/api/panelists/assign-survey',
        {
          surveyId: selectedSurveyId,
          panelistIds: targetMode === 'all' ? [] : selectedPanelistIds,
        },
        token
      );
      addToast('Survey assigned to panelists (hidden from public users & vendors, no rewards).', 'success');
      await loadPanelists();
      if (onSurveysChanged) await onSurveysChanged();
    } catch (e: any) {
      addToast(e?.message || 'Failed to assign survey', 'error');
    } finally {
      setAssigning(false);
    }
  };

  const handleUnassignSurvey = async (survey: Survey) => {
    if (!confirm(`Unassign "${survey.title}" from Panelists and return it to public visibility?`)) {
      return;
    }
    try {
      await apiPost('/api/panelists/unassign-survey', { surveyId: survey.id }, token);
      addToast(`"${survey.title}" is now public again.`, 'info');
      await loadPanelists();
      if (onSurveysChanged) await onSurveysChanged();
    } catch (e: any) {
      addToast(e?.message || 'Failed to unassign survey', 'error');
    }
  };

  const togglePanelistSelection = (id: string) => {
    setSelectedPanelistIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const copyLoginUrl = async () => {
    const loginUrl = `${window.location.origin}/auth`;
    await navigator.clipboard.writeText(loginUrl);
    addToast('Panelist login URL copied!', 'success');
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

  const panelistSurveys = surveys.filter((s) => s.visibility === 'panelist_only');
  const totalAttempts = panelists.reduce((sum, p) => sum + (p.stats?.totalAttempts || 0), 0);
  const totalCompletes = panelists.reduce((sum, p) => sum + (p.stats?.completes || 0), 0);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-outfit font-bold text-3xl text-navy mb-2">Panelists</h1>
          <p className="font-jakarta text-navy-light">
            Create Panelist IDs, assign private Panelist surveys (no rewards shown), and review each panelist's isolated completion metrics.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <PlayfulButton
            variant="secondary"
            size="sm"
            onClick={copyLoginUrl}
            leftIcon={<Copy className="w-4 h-4" />}
          >
            Copy Login Link
          </PlayfulButton>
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
            <UserCheck className="w-4 h-4 text-teal" />
          </div>
          <p className="font-outfit font-bold text-2xl text-navy">{panelists.length}</p>
        </PlayfulCard>
        <PlayfulCard className="p-4">
          <div className="flex items-center justify-between mb-1">
            <span className="font-jakarta text-xs text-navy-light">Panelist-Only Surveys</span>
            <ClipboardList className="w-4 h-4 text-violet" />
          </div>
          <p className="font-outfit font-bold text-2xl text-navy">{panelistSurveys.length}</p>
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
            <span className="font-jakarta text-xs text-navy-light">Total Completed</span>
            <CheckCircle2 className="w-4 h-4 text-green" />
          </div>
          <p className="font-outfit font-bold text-2xl text-green">{totalCompletes}</p>
        </PlayfulCard>
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        {/* Create Panelist ID */}
        <PlayfulCard className="p-6">
          <div className="flex items-center gap-3 mb-5">
            <div className="w-10 h-10 rounded-xl bg-teal/15 border-2 border-teal flex items-center justify-center">
              <UserPlus className="w-5 h-5 text-teal" />
            </div>
            <div>
              <h2 className="font-outfit font-bold text-xl text-navy">Create Panelist ID</h2>
              <p className="font-jakarta text-xs text-navy-light">
                Panelists sign in at <span className="font-mono">/auth</span> and open their private <span className="font-mono">/panelist</span> dashboard.
              </p>
            </div>
          </div>

          <form onSubmit={handleCreatePanelist} className="space-y-4">
            <PlayfulInput
              label="Full Name *"
              placeholder="e.g., Riya Sharma"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              required
            />
            <PlayfulInput
              label="Email / Panelist Login ID *"
              type="email"
              placeholder="panelist@company.com"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              required
            />
            <PlayfulInput
              label="Phone (Optional)"
              placeholder="+91 98765 43210"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
            />
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="font-outfit font-semibold text-sm text-navy">Password *</label>
                <button
                  type="button"
                  onClick={generatePassword}
                  className="font-outfit font-semibold text-xs text-violet hover:underline"
                >
                  Generate Password
                </button>
              </div>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  placeholder="Min 6 characters"
                  required
                  minLength={6}
                  className="w-full px-4 py-3 pr-11 bg-white border-2 border-navy rounded-2xl font-jakarta text-base text-navy placeholder:text-navy-light/50 focus:outline-none focus:shadow-[4px_4px_0_#7B61FF] transition-all"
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

            <PlayfulButton
              type="submit"
              variant="primary"
              className="w-full"
              isLoading={submitting}
              leftIcon={<UserPlus className="w-4 h-4" />}
            >
              Create Panelist Account
            </PlayfulButton>
          </form>
        </PlayfulCard>

        {/* Quick Assign Existing Survey to Panelists */}
        <PlayfulCard className="p-6">
          <div className="flex items-center gap-3 mb-5">
            <div className="w-10 h-10 rounded-xl bg-violet/10 border-2 border-violet flex items-center justify-center">
              <Link2 className="w-5 h-5 text-violet" />
            </div>
            <div>
              <h2 className="font-outfit font-bold text-xl text-navy">Assign Survey to Panelists</h2>
              <p className="font-jakarta text-xs text-navy-light">
                Assigned surveys are visible <strong>only</strong> to selected/all Panelists with rewards hidden.
              </p>
            </div>
          </div>

          <form onSubmit={handleAssignSurvey} className="space-y-4">
            <div>
              <label className="font-outfit font-semibold text-sm text-navy mb-2 block">
                Select Survey
              </label>
              <select
                value={selectedSurveyId}
                onChange={(e) => setSelectedSurveyId(e.target.value)}
                className="w-full px-4 py-3 bg-white border-2 border-navy rounded-2xl font-jakarta text-sm text-navy focus:outline-none focus:shadow-[4px_4px_0_#7B61FF] transition-all"
              >
                {surveys.length === 0 && <option value="">No surveys available</option>}
                {surveys.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title} ({s.visibility === 'panelist_only' ? 'Panelist Only' : s.visibility === 'vendors_only' ? 'Vendors Only' : 'Public'})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="font-outfit font-semibold text-sm text-navy mb-2 block">
                Assign To
              </label>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setTargetMode('all')}
                  className={`p-3 rounded-xl border-2 text-left font-outfit font-bold text-xs transition-all ${
                    targetMode === 'all'
                      ? 'bg-teal text-white border-navy shadow-hard-sm'
                      : 'bg-white text-navy border-navy/25 hover:border-navy'
                  }`}
                >
                  All Panelists (Recommended)
                </button>
                <button
                  type="button"
                  onClick={() => setTargetMode('specific')}
                  className={`p-3 rounded-xl border-2 text-left font-outfit font-bold text-xs transition-all ${
                    targetMode === 'specific'
                      ? 'bg-navy text-white border-navy shadow-hard-sm'
                      : 'bg-white text-navy border-navy/25 hover:border-navy'
                  }`}
                >
                  Specific Panelists
                </button>
              </div>
            </div>

            {targetMode === 'specific' && (
              <div className="p-3 rounded-xl border-2 border-navy/15 bg-periwinkle/30 max-h-40 overflow-y-auto space-y-2">
                {panelists.length === 0 ? (
                  <p className="font-jakarta text-xs text-navy-light">
                    Create at least one Panelist ID first.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {panelists.map((p) => {
                      const chosen = selectedPanelistIds.includes(p.id);
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => togglePanelistSelection(p.id)}
                          className={`px-3 py-1.5 rounded-xl border-2 text-xs font-outfit font-semibold transition-all ${
                            chosen
                              ? 'bg-navy text-white border-navy'
                              : 'bg-white text-navy border-navy/30 hover:border-navy'
                          }`}
                        >
                          {chosen ? '✓ ' : ''}
                          {p.name}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            <PlayfulButton
              type="submit"
              variant="secondary"
              className="w-full"
              isLoading={assigning}
              disabled={surveys.length === 0}
              leftIcon={<Users className="w-4 h-4" />}
            >
              Assign to Panelists
            </PlayfulButton>
          </form>

          {panelistSurveys.length > 0 && (
            <div className="mt-5 pt-4 border-t-2 border-navy/10 space-y-2">
              <p className="font-outfit font-bold text-xs uppercase tracking-wider text-navy-light">
                Currently Assigned Panelist Surveys ({panelistSurveys.length})
              </p>
              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                {panelistSurveys.map((s) => {
                  const assignedIds = s.assignedPanelists || [];
                  return (
                    <div
                      key={s.id}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-navy/15 bg-white"
                    >
                      <div className="min-w-0">
                        <p className="font-outfit font-bold text-sm text-navy truncate">{s.title}</p>
                        <p className="font-jakarta text-[11px] text-navy-light">
                          {assignedIds.length === 0
                            ? 'Assigned to all active panelists'
                            : `Assigned to ${assignedIds.length} panelist(s)`}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleUnassignSurvey(s)}
                        className="px-2.5 py-1 rounded-lg border border-pink/40 text-pink hover:bg-pink/10 font-outfit font-semibold text-xs shrink-0"
                      >
                        Unassign
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </PlayfulCard>
      </div>

      {/* Panelists List */}
      <PlayfulCard className="p-6">
        <h2 className="font-outfit font-bold text-xl text-navy mb-4">
          Panelist Accounts ({panelists.length})
        </h2>

        {loading ? (
          <div className="py-12 text-center font-jakarta text-navy-light">Loading panelists...</div>
        ) : panelists.length === 0 ? (
          <div className="py-12 text-center border-2 border-dashed border-navy/20 rounded-2xl">
            <UserCheck className="w-10 h-10 text-teal/40 mx-auto mb-2" />
            <p className="font-outfit font-bold text-navy mb-1">No Panelists Created Yet</p>
            <p className="font-jakarta text-sm text-navy-light">
              Create your first Panelist ID using the form above to let them access assigned surveys on `/panelist`.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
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
                  className="p-4 rounded-xl border-2 border-navy/15 bg-white hover:border-teal/50 transition-colors space-y-4"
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
                            ? 'text-yellow hover:bg-yellow/10'
                            : 'text-green hover:bg-green/10'
                        }`}
                      >
                        <Power className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeletePanelist(p)}
                        title="Delete Panelist"
                        className="p-2 rounded-lg text-pink hover:bg-pink/10 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Isolated Performance Stats (Zero Rewards Shown) */}
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 pt-3 border-t border-navy/10 text-center">
                    <div className="p-2 rounded-lg bg-periwinkle/60">
                      <p className="font-mono font-bold text-sm text-navy">{stats.assignedSurveyCount}</p>
                      <p className="font-jakarta text-[11px] text-navy-light">Assigned</p>
                    </div>
                    <div className="p-2 rounded-lg bg-periwinkle/60">
                      <p className="font-mono font-bold text-sm text-navy">{stats.totalAttempts}</p>
                      <p className="font-jakarta text-[11px] text-navy-light">Attempts</p>
                    </div>
                    <div className="p-2 rounded-lg bg-green/10">
                      <p className="font-mono font-bold text-sm text-green flex items-center justify-center gap-1">
                        <CheckCircle2 className="w-3 h-3" />
                        {stats.completes}
                      </p>
                      <p className="font-jakarta text-[11px] text-navy-light">Complete</p>
                    </div>
                    <div className="p-2 rounded-lg bg-pink/10">
                      <p className="font-mono font-bold text-sm text-pink flex items-center justify-center gap-1">
                        <XCircle className="w-3 h-3" />
                        {stats.terminates}
                      </p>
                      <p className="font-jakarta text-[11px] text-navy-light">Terminate</p>
                    </div>
                    <div className="p-2 rounded-lg bg-yellow/10">
                      <p className="font-mono font-bold text-sm text-yellow flex items-center justify-center gap-1">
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
