import React, { useState, useEffect } from 'react';
import {
  ExternalLink,
  FileText,
  Plus,
  Trash2,
  Check,
  X,
  ChevronUp,
  ChevronDown,
  Save,
} from 'lucide-react';
import { PlayfulCard, PlayfulButton } from '@/components/ui/playful';
import { CustomPreScreenerForm } from '@/components/CustomPreScreenerForm';
import SurveyVisibilitySelector, { type SurveyVisibilityOption } from '@/components/admin/SurveyVisibilitySelector';
import { apiGet, apiPost } from '@/lib/api';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/useToast';
import type { PanelistAccount, PreScreenerQuestion, Survey } from '@/types';

interface CreateSurveyTabProps {
  templateList?: PreScreenerQuestion[];
  onCreated?: (survey: Survey) => void | Promise<void>;
  onCancel?: () => void;
}

const initialFormState = {
  title: '',
  description: '',
  link: '',
  isExternal: true,
  pointsReward: 50,
  timeEstimate: 5,
  status: 'active' as 'active' | 'inactive',
  visibility: 'all' as SurveyVisibilityOption,
  assignedPanelists: [] as string[],
  strictIpCheck: true,
  strictUidCheck: true,
  allowedCountries: [] as string[],
  category: 'Technology',
  difficulty: 'easy' as 'easy' | 'medium' | 'hard',
  targetPanel: 'all' as string,
  targetRole: '',
  targetIndustry: '',
};

const CreateSurveyTab: React.FC<CreateSurveyTabProps> = ({
  templateList: externalTemplates,
  onCreated,
  onCancel,
}) => {
  const { token, user } = useAuth();
  const { addToast } = useToast();

  const [formData, setFormData] = useState(initialFormState);
  const [internalQuestions, setInternalQuestions] = useState<any[]>([]);
  const [templateList, setTemplateList] = useState<PreScreenerQuestion[]>(externalTemplates || []);
  const [panelistsList, setPanelistsList] = useState<Array<{ id: string; name: string; email: string }>>([]);
  const [selectedPreScreeners, setSelectedPreScreeners] = useState<PreScreenerQuestion[]>([]);
  const [customPreScreeners, setCustomPreScreeners] = useState<PreScreenerQuestion[]>([]);
  const [showPreScreenerForm, setShowPreScreenerForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (user?.role !== 'admin' || !token) return;
    let cancelled = false;
    apiGet<{ panelists: PanelistAccount[] }>('/api/panelists', token)
      .then((res) => {
        if (!cancelled) {
          setPanelistsList(
            (res.panelists || [])
              .filter((p) => p.isActive !== false)
              .map((p) => ({ id: p.id, name: p.name, email: p.email }))
          );
        }
      })
      .catch(() => {
        /* ignore if not admin or empty */
      });
    return () => {
      cancelled = true;
    };
  }, [user?.role, token]);

  useEffect(() => {
    if (externalTemplates && externalTemplates.length > 0) {
      setTemplateList(externalTemplates);
      return;
    }
    let cancelled = false;
    apiGet<{ templates: PreScreenerQuestion[] }>('/api/pre-screener-templates', token)
      .then((res) => {
        if (!cancelled) setTemplateList(res.templates || []);
      })
      .catch(() => {
        /* fallback empty templates */
      });
    return () => {
      cancelled = true;
    };
  }, [externalTemplates, token]);

  const addQuestion = () => {
    setInternalQuestions((prev) => [
      ...prev,
      {
        id: `q${Date.now()}`,
        type: 'mcq' as const,
        question: '',
        options: ['', ''],
        required: true,
      },
    ]);
  };

  const removeQuestion = (id: string) => {
    setInternalQuestions((prev) => prev.filter((q) => q.id !== id));
  };

  const updateQuestion = (id: string, updates: any) => {
    setInternalQuestions((prev) => prev.map((q) => (q.id === id ? { ...q, ...updates } : q)));
  };

  const addOption = (questionId: string) => {
    setInternalQuestions((prev) =>
      prev.map((q) => (q.id === questionId ? { ...q, options: [...(q.options || []), ''] } : q))
    );
  };

  const updateOption = (questionId: string, index: number, value: string) => {
    setInternalQuestions((prev) =>
      prev.map((q) => {
        if (q.id === questionId) {
          const next = [...(q.options || [])];
          next[index] = value;
          return { ...q, options: next };
        }
        return q;
      })
    );
  };

  const removeOption = (questionId: string, index: number) => {
    setInternalQuestions((prev) =>
      prev.map((q) => {
        if (q.id === questionId) {
          const next = [...(q.options || [])];
          next.splice(index, 1);
          return { ...q, options: next };
        }
        return q;
      })
    );
  };

  const togglePreScreener = (ps: PreScreenerQuestion) => {
    setSelectedPreScreeners((prev) => {
      const exists = prev.find((p) => p.id === ps.id);
      return exists ? prev.filter((p) => p.id !== ps.id) : [...prev, ps];
    });
  };

  const addCustomPreScreener = () => {
    const newQuestion: PreScreenerQuestion = {
      id: `custom_${Date.now()}`,
      question: '',
      type: 'text',
      condition: 'equals',
      value: '',
    };
    setCustomPreScreeners((prev) => [...prev, newQuestion]);
  };

  const removeCustomPreScreener = (id: string) => {
    setCustomPreScreeners((prev) => prev.filter((q) => q.id !== id));
    setSelectedPreScreeners((prev) => prev.filter((q) => q.id !== id));
  };

  const updateCustomPreScreener = (id: string, updates: Partial<PreScreenerQuestion>) => {
    setCustomPreScreeners((prev) => prev.map((q) => (q.id === id ? { ...q, ...updates } : q)));
    setSelectedPreScreeners((prev) => prev.map((q) => (q.id === id ? { ...q, ...updates } : q)));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setSubmitting(true);
    try {
      const res = await apiPost<{ survey: Survey }>(
        '/api/surveys',
        {
          ...formData,
          pointsReward: formData.visibility === 'all' ? formData.pointsReward : 0,
          assignedPanelists:
            formData.visibility === 'panelist_only' ? formData.assignedPanelists : [],
          isNew: true,
          preScreener: selectedPreScreeners,
          questions: formData.isExternal ? undefined : internalQuestions,
        },
        token
      );
      setFormData(initialFormState);
      setSelectedPreScreeners([]);
      setCustomPreScreeners([]);
      setInternalQuestions([]);
      addToast('🎉 Survey created successfully!', 'success');
      if (onCreated) {
        await onCreated(res.survey);
      }
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to create survey', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-outfit font-bold text-3xl text-navy mb-2">Create New Survey</h1>
        <p className="font-jakarta text-navy-light">Fill in the details below</p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        <PlayfulCard className="p-6">
          <h2 className="font-outfit font-bold text-xl text-navy mb-6">Basic Information</h2>
          <div className="space-y-4">
            <div className="grid sm:grid-cols-2 gap-4 mb-4">
              <button
                type="button"
                onClick={() => setFormData({ ...formData, isExternal: true })}
                className={`flex items-center justify-center gap-2 p-4 border-2 border-navy rounded-2xl font-jakarta font-bold transition-all ${
                  formData.isExternal
                    ? 'bg-violet text-white shadow-hard scale-105'
                    : 'bg-white text-navy hover:bg-periwinkle'
                }`}
              >
                <ExternalLink className="w-5 h-5" />
                External Survey
              </button>
              <button
                type="button"
                onClick={() => setFormData({ ...formData, isExternal: false })}
                className={`flex items-center justify-center gap-2 p-4 border-2 border-navy rounded-2xl font-jakarta font-bold transition-all ${
                  !formData.isExternal
                    ? 'bg-violet text-white shadow-hard scale-105'
                    : 'bg-white text-navy hover:bg-periwinkle'
                }`}
              >
                <FileText className="w-5 h-5" />
                Internal Survey
              </button>
            </div>

            <div>
              <label className="font-outfit font-semibold text-sm text-navy mb-2 block">
                Survey Title *
              </label>
              <input
                type="text"
                value={formData.title}
                onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                placeholder="e.g., Tech Gadgets Survey"
                className="w-full px-4 py-3 bg-white border-2 border-navy rounded-2xl font-jakarta text-base text-navy placeholder:text-navy/50 focus:outline-none focus:shadow-[4px_4px_0_#7B61FF] transition-all"
                required
              />
            </div>

            <div>
              <label className="font-outfit font-semibold text-sm text-navy mb-2 block">
                Description *
              </label>
              <textarea
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                placeholder="Brief description of the survey..."
                rows={3}
                className="w-full px-4 py-3 bg-white border-2 border-navy rounded-2xl font-jakarta text-base text-navy placeholder:text-navy/50 focus:outline-none focus:shadow-[4px_4px_0_#7B61FF] transition-all resize-none"
                required
              />
            </div>

            {formData.isExternal && (
              <div>
                <label className="font-outfit font-semibold text-sm text-navy mb-2 block">
                  External Survey Link *
                </label>
                <input
                  type="url"
                  value={formData.link}
                  onChange={(e) => setFormData({ ...formData, link: e.target.value })}
                  placeholder="https://example.com/survey"
                  className="w-full px-4 py-3 bg-white border-2 border-navy rounded-2xl font-jakarta text-base text-navy placeholder:text-navy/50 focus:outline-none focus:shadow-[4px_4px_0_#7B61FF] transition-all"
                  required={formData.isExternal}
                />
              </div>
            )}

            <div className={`grid ${formData.visibility !== 'all' ? 'sm:grid-cols-1' : 'sm:grid-cols-2'} gap-4`}>
              {formData.visibility === 'all' && (
                <div>
                  <label className="font-outfit font-semibold text-sm text-navy mb-2 block">
                    Points Reward *
                  </label>
                  <input
                    type="number"
                    value={formData.pointsReward}
                    onChange={(e) => setFormData({ ...formData, pointsReward: Number(e.target.value) })}
                    min={1}
                    className="w-full px-4 py-3 bg-white border-2 border-navy rounded-2xl font-jakarta text-base text-navy focus:outline-none focus:shadow-[4px_4px_0_#7B61FF] transition-all"
                    required
                  />
                </div>
              )}

              <div>
                <label className="font-outfit font-semibold text-sm text-navy mb-2 block">
                  Time Estimate (minutes) *
                </label>
                <input
                  type="number"
                  value={formData.timeEstimate}
                  onChange={(e) => setFormData({ ...formData, timeEstimate: Number(e.target.value) })}
                  min={1}
                  className="w-full px-4 py-3 bg-white border-2 border-navy rounded-2xl font-jakarta text-base text-navy focus:outline-none focus:shadow-[4px_4px_0_#7B61FF] transition-all"
                  required
                />
              </div>
            </div>

            <div className="grid sm:grid-cols-3 gap-4">
              <div>
                <label className="font-outfit font-semibold text-sm text-navy mb-2 block">Status</label>
                <select
                  value={formData.status}
                  onChange={(e) =>
                    setFormData({ ...formData, status: e.target.value as 'active' | 'inactive' })
                  }
                  className="w-full px-4 py-3 bg-white border-2 border-navy rounded-2xl font-jakarta text-base text-navy focus:outline-none focus:shadow-[4px_4px_0_#7B61FF] transition-all"
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>

              <div>
                <label className="font-outfit font-semibold text-sm text-navy mb-2 block">Category</label>
                <select
                  value={formData.category}
                  onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                  className="w-full px-4 py-3 bg-white border-2 border-navy rounded-2xl font-jakarta text-base text-navy focus:outline-none focus:shadow-[4px_4px_0_#7B61FF] transition-all"
                >
                  <option value="Technology">Technology</option>
                  <option value="Food & Beverage">Food & Beverage</option>
                  <option value="Entertainment">Entertainment</option>
                  <option value="Health & Fitness">Health & Fitness</option>
                  <option value="Travel">Travel</option>
                  <option value="Finance">Finance</option>
                  <option value="Other">Other</option>
                </select>
              </div>

              <div>
                <label className="font-outfit font-semibold text-sm text-navy mb-2 block">Difficulty</label>
                <select
                  value={formData.difficulty}
                  onChange={(e) =>
                    setFormData({ ...formData, difficulty: e.target.value as 'easy' | 'medium' | 'hard' })
                  }
                  className="w-full px-4 py-3 bg-white border-2 border-navy rounded-2xl font-jakarta text-base text-navy focus:outline-none focus:shadow-[4px_4px_0_#7B61FF] transition-all"
                >
                  <option value="easy">Easy</option>
                  <option value="medium">Medium</option>
                  <option value="hard">Hard</option>
                </select>
              </div>
            </div>

            {/* Visibility, Geo & Duplicate IP Protection */}
            <SurveyVisibilitySelector
              value={formData.visibility}
              onChange={(visibility) => setFormData({ ...formData, visibility })}
              strictIpCheck={formData.strictIpCheck}
              onStrictIpCheckChange={(strictIpCheck) => setFormData({ ...formData, strictIpCheck })}
              strictUidCheck={formData.strictUidCheck}
              onStrictUidCheckChange={(strictUidCheck) =>
                setFormData({ ...formData, strictUidCheck })
              }
              allowedCountries={formData.allowedCountries}
              onAllowedCountriesChange={(allowedCountries) =>
                setFormData({ ...formData, allowedCountries })
              }
              assignedPanelists={formData.assignedPanelists}
              onAssignedPanelistsChange={(assignedPanelists) =>
                setFormData({ ...formData, assignedPanelists })
              }
              panelistsList={panelistsList}
            />

            {/* Target Panel & Audience Targeting */}
            <div className="pt-4 border-t-2 border-navy/10 space-y-3">
              <div>
                <h4 className="font-outfit font-bold text-base text-navy">
                  🎯 Target Panel & Audience Role
                </h4>
                <p className="font-jakarta text-xs text-navy/60">
                  Match this survey directly to panelists by their panel portal, job title/role, and industry.
                </p>
              </div>

              <div className="grid sm:grid-cols-3 gap-4">
                <div>
                  <label className="font-outfit font-semibold text-xs text-navy mb-1.5 block">
                    Target Panel
                  </label>
                  <select
                    value={formData.targetPanel}
                    onChange={(e) => setFormData({ ...formData, targetPanel: e.target.value })}
                    className="w-full px-3.5 py-2.5 bg-white border-2 border-navy rounded-xl font-jakarta text-sm text-navy focus:outline-none focus:shadow-[3px_3px_0_#7B61FF] transition-all"
                  >
                    <option value="all">All Panels & General Users</option>
                    <option value="b2b">B2B Decision Makers Panel</option>
                    <option value="b2c">B2C Consumer & Lifestyle Panel</option>
                    <option value="patients-carers">Patients & Caregivers Panel</option>
                    <option value="healthcare-professionals">Healthcare Professionals Panel</option>
                  </select>
                </div>

                <div>
                  <label className="font-outfit font-semibold text-xs text-navy mb-1.5 block">
                    Target Role(s) (Optional)
                  </label>
                  <input
                    type="text"
                    value={formData.targetRole}
                    onChange={(e) => setFormData({ ...formData, targetRole: e.target.value })}
                    placeholder="e.g. CEO, Founder, Director, Doctor"
                    className="w-full px-3.5 py-2.5 bg-white border-2 border-navy rounded-xl font-jakarta text-sm text-navy placeholder:text-navy/40 focus:outline-none focus:shadow-[3px_3px_0_#7B61FF] transition-all"
                  />
                </div>

                <div>
                  <label className="font-outfit font-semibold text-xs text-navy mb-1.5 block">
                    Target Industry (Optional)
                  </label>
                  <input
                    type="text"
                    value={formData.targetIndustry}
                    onChange={(e) => setFormData({ ...formData, targetIndustry: e.target.value })}
                    placeholder="e.g. Technology, Healthcare, Finance"
                    className="w-full px-3.5 py-2.5 bg-white border-2 border-navy rounded-xl font-jakarta text-sm text-navy placeholder:text-navy/40 focus:outline-none focus:shadow-[3px_3px_0_#7B61FF] transition-all"
                  />
                </div>
              </div>
            </div>
          </div>
        </PlayfulCard>

        {/* Internal Questions Section */}
        {!formData.isExternal && (
          <PlayfulCard className="p-6">
            <div className="flex items-center justify-between mb-6">
              <div>
                <h2 className="font-outfit font-bold text-xl text-navy">Survey Questions</h2>
                <p className="font-jakarta text-sm text-navy-light">
                  Add the questions for your internal survey
                </p>
              </div>
              <PlayfulButton type="button" size="sm" onClick={addQuestion} leftIcon={<Plus className="w-4 h-4" />}>
                Add Question
              </PlayfulButton>
            </div>

            <div className="space-y-6">
              {internalQuestions.length === 0 ? (
                <div className="text-center py-10 bg-periwinkle/30 border-2 border-dashed border-navy/20 rounded-2xl">
                  <p className="font-jakarta text-navy-light">
                    No questions added yet. Click "Add Question" to start.
                  </p>
                </div>
              ) : (
                internalQuestions.map((q, qIndex) => (
                  <div key={q.id} className="p-5 bg-white border-2 border-navy rounded-2xl shadow-hard transition-all">
                    <div className="flex items-start justify-between mb-4">
                      <span className="w-8 h-8 bg-navy text-white rounded-full flex items-center justify-center font-outfit font-bold text-sm">
                        {qIndex + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeQuestion(q.id)}
                        className="p-2 hover:bg-pink/20 rounded-xl transition-colors"
                      >
                        <Trash2 className="w-4 h-4 text-pink-600" />
                      </button>
                    </div>

                    <div className="space-y-4">
                      <div className="grid sm:grid-cols-2 gap-4">
                        <div>
                          <label className="font-outfit font-semibold text-xs text-navy-light mb-1 block uppercase tracking-wider">
                            Question Type
                          </label>
                          <select
                            value={q.type}
                            onChange={(e) => updateQuestion(q.id, { type: e.target.value })}
                            className="w-full px-4 py-2 bg-periwinkle/30 border-2 border-navy rounded-xl font-jakarta text-sm text-navy focus:outline-none transition-all"
                          >
                            <option value="mcq">Multiple Choice</option>
                            <option value="text">Short Answer</option>
                            <option value="rating">Rating (1-5)</option>
                          </select>
                        </div>
                        <div className="flex items-end pb-2">
                          <label className="flex items-center gap-2 cursor-pointer group">
                            <div
                              className={`w-5 h-5 border-2 border-navy rounded flex items-center justify-center transition-all ${
                                q.required ? 'bg-violet' : 'bg-white'
                              }`}
                            >
                              {q.required && <Check className="w-3 h-3 text-white" />}
                            </div>
                            <input
                              type="checkbox"
                              checked={q.required}
                              onChange={(e) => updateQuestion(q.id, { required: e.target.checked })}
                              className="hidden"
                            />
                            <span className="font-jakarta text-sm text-navy font-medium group-hover:text-violet">
                              Required Question
                            </span>
                          </label>
                        </div>
                      </div>

                      <div>
                        <label className="font-outfit font-semibold text-xs text-navy-light mb-1 block uppercase tracking-wider">
                          Question Text
                        </label>
                        <input
                          type="text"
                          value={q.question}
                          onChange={(e) => updateQuestion(q.id, { question: e.target.value })}
                          placeholder="e.g., How often do you use our service?"
                          className="w-full px-4 py-3 bg-white border-2 border-navy rounded-xl font-jakarta text-base text-navy placeholder:text-navy/30 focus:outline-none focus:border-violet transition-all"
                        />
                      </div>

                      {q.type === 'mcq' && (
                        <div className="space-y-3 pt-2">
                          <label className="font-outfit font-semibold text-xs text-navy-light mb-1 block uppercase tracking-wider">
                            Options
                          </label>
                          <div className="grid gap-2">
                            {q.options?.map((option: string, oIndex: number) => (
                              <div key={oIndex} className="flex gap-2">
                                <input
                                  type="text"
                                  value={option}
                                  onChange={(e) => updateOption(q.id, oIndex, e.target.value)}
                                  placeholder={`Option ${oIndex + 1}`}
                                  className="flex-1 px-4 py-2 bg-periwinkle/20 border-2 border-navy/20 rounded-xl font-jakarta text-sm text-navy focus:border-violet focus:outline-none transition-all"
                                />
                                <button
                                  type="button"
                                  onClick={() => removeOption(q.id, oIndex)}
                                  disabled={q.options.length <= 1}
                                  className="p-2 hover:bg-pink/10 text-navy-light hover:text-pink-600 disabled:opacity-30 transition-colors"
                                >
                                  <X className="w-4 h-4" />
                                </button>
                              </div>
                            ))}
                          </div>
                          <button
                            type="button"
                            onClick={() => addOption(q.id)}
                            className="flex items-center gap-2 px-4 py-2 border-2 border-dashed border-navy/20 rounded-xl font-jakarta text-xs text-navy-light hover:border-violet hover:text-violet transition-all"
                          >
                            <Plus className="w-3 h-3" />
                            Add Option
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </PlayfulCard>
        )}

        {/* Pre-Screener Section */}
        <PlayfulCard className="p-6">
          <div
            className="flex items-center justify-between cursor-pointer"
            onClick={() => setShowPreScreenerForm(!showPreScreenerForm)}
          >
            <div>
              <h2 className="font-outfit font-bold text-xl text-navy">Pre-Screener Questions</h2>
              <p className="font-jakarta text-sm text-navy-light">
                Filter participants based on criteria
              </p>
            </div>
            <button type="button" className="p-2 hover:bg-periwinkle rounded-xl transition-colors">
              {showPreScreenerForm ? (
                <ChevronUp className="w-5 h-5 text-navy" />
              ) : (
                <ChevronDown className="w-5 h-5 text-navy" />
              )}
            </button>
          </div>

          {showPreScreenerForm && (
            <CustomPreScreenerForm
              templateList={templateList}
              customPreScreeners={customPreScreeners}
              selectedPreScreeners={selectedPreScreeners}
              onTogglePreScreener={togglePreScreener}
              onAddCustom={addCustomPreScreener}
              onRemoveCustom={removeCustomPreScreener}
              onUpdateCustom={updateCustomPreScreener}
            />
          )}
        </PlayfulCard>

        {/* Submit */}
        <div className="flex gap-4">
          <PlayfulButton
            type="submit"
            variant="primary"
            size="lg"
            isLoading={submitting}
            leftIcon={<Save className="w-5 h-5" />}
          >
            Create Survey
          </PlayfulButton>
          {onCancel && (
            <PlayfulButton type="button" variant="secondary" size="lg" onClick={onCancel}>
              Cancel
            </PlayfulButton>
          )}
        </div>
      </form>
    </div>
  );
};

export default CreateSurveyTab;
