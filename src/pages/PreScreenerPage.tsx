import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  Coins,
  Check,
  AlertCircle,
  X,
  ExternalLink,
  Shield,
  PartyPopper,
} from 'lucide-react';
import { PlayfulButton, PlayfulCard, PlayfulBadge, PlayfulProgress } from '@/components/ui/playful';
import { DecorativeBlob, DotGrid, IconCircle } from '@/components/decorations';
import type { Survey, User, Vendor } from '@/types';
import { validatePreScreener, type PreScreenerAnswer } from '@/lib/preScreenerValidation';
import { apiGet, apiPost, API_BASE_URL } from '@/lib/api';
import {
  clearPanelistSession,
  clearVendorSession,
  getPanelistSession,
  getVendorPid,
  getVendorSession,
  storePanelistSession,
  storeVendorSession,
} from '@/lib/vendorSession';
import { checkSurveyIpEntry, redirectBlockedEntry, saveSurveyEntryToken } from '@/lib/surveyIpGuard';
import { BrandLogo } from '@/components/brand/BrandLogo';
import { useToast } from '@/hooks/useToast';
import { getStoredToken, useAuth } from '@/hooks/useAuth';
import { useSurveyTracker } from '@/components/SurveyTracker';
import { resolveExternalSurveyLink } from '@/lib/urlUtils';
import confetti from 'canvas-confetti';

/**
 * Pre-Screener Page with Vendor Support
 * 
 * Extended functionality:
 * - Checks for vendor session
 * - Tracks responses (complete/terminate/quota)
 * - Redirects to vendor URLs when applicable
 * - Shows completion celebration
 * - Logs activity
 */
const PreScreenerPage: React.FC = () => {
  const navigate = useNavigate();
  const { surveyId } = useParams<{ surveyId: string }>();
  const { addToast } = useToast();
  const { user, refreshUser, setAuthUser } = useAuth();
  const [searchParams] = useSearchParams();

  const [survey, setSurvey] = useState<Survey | undefined>(undefined);
  const [loadingSurvey, setLoadingSurvey] = useState(true);

  // Get uid from URL parameters (support common vendor parameter names)
  const uid = (
    searchParams.get('uid') ||
    searchParams.get('UID') ||
    searchParams.get('user_id') ||
    searchParams.get('userid') ||
    searchParams.get('rid') ||
    searchParams.get('respid') ||
    searchParams.get('user') ||
    ''
  ).trim() || null;
  
  console.log('PreScreenerPage loaded - UID:', uid);

  // Check for vendor or panelist & optional PID from URL or active session
  const paramVendorId = searchParams.get('vendor') || searchParams.get('vendorId');
  const storedVendorId = getVendorSession();
  const effectiveVendorId = paramVendorId || storedVendorId;
  const paramPanelistId = searchParams.get('panelist') || searchParams.get('panelistId');
  const effectivePanelistId =
    paramPanelistId ||
    (!effectiveVendorId ? getPanelistSession() : null) ||
    (!effectiveVendorId && user?.role === 'panelist' ? user.id : null);
  const vendorPid = (
    searchParams.get('pid') ||
    searchParams.get('PID') ||
    searchParams.get('prid') ||
    searchParams.get('project_id') ||
    searchParams.get('projectid') ||
    searchParams.get('vendor_pid') ||
    getVendorPid() ||
    ''
  ).replace(/[\u200B-\u200D\uFEFF]/g, '').trim() || null;

  const [vendorId, setVendorId] = useState<string | null>(effectiveVendorId || null);
  const [vendor, setVendor] = useState<Vendor | undefined>(undefined);
  const [vendorReady, setVendorReady] = useState(!effectiveVendorId);
  const [ipCheckReady, setIpCheckReady] = useState(false);
  const [ipAllowed, setIpAllowed] = useState(false);
  const ipEntryTokenRef = useRef<string>('');
  const resolvedEntryLinkRef = useRef<string>('');
  const sessionRegPromiseRef = useRef<Promise<void> | null>(null);

  const getTargetExternalLink = () =>
    resolvedEntryLinkRef.current ||
    survey?.link ||
    survey?.countryLinks?.[0]?.link ||
    '';

  const getEffectiveProjectPid = () => {
    if (vendorPid) return vendorPid;
    if ((survey as any)?.pid) return String((survey as any).pid);
    const linkCandidate = getTargetExternalLink();
    if (linkCandidate) {
      try {
        const u = new URL(linkCandidate.trim());
        const p = u.searchParams.get('projectid') || u.searchParams.get('project_id') || u.searchParams.get('gid') || u.searchParams.get('pid');
        if (p && !/^(x{2,}|\[.*|\{.*)$/i.test(p.trim())) return p.trim();
      } catch {
        /* ignore */
      }
    }
    return survey?.id || surveyId || '';
  };

  const [answers, setAnswers] = useState<PreScreenerAnswer[]>([]);
  const [currentStep, setCurrentStep] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Helper function to navigate to dashboard or login
  const navigateToDashboard = () => {
    clearVendorSession();
    clearPanelistSession();
    if (user) {
      if (user.role === 'panelist') {
        navigate('/panelist');
      } else if (user.role === 'subadmin') {
        navigate('/sub-admin');
      } else if (user.role === 'admin') {
        navigate('/admin');
      } else if (user.panelType && user.panelType !== 'general') {
        navigate('/panels/dashboard');
      } else {
        navigate('/dashboard');
      }
    } else {
      navigate('/');
    }
  };
  const [result, setResult] = useState<'pending' | 'passed' | 'failed'>('pending');
  const [failureMessage, setFailureMessage] = useState('');
  const [showCelebration, setShowCelebration] = useState(false);

  // Survey tracking integration for non-vendor users
  const { startTracking, completeTracking, trackingData } = useSurveyTracker(surveyId || '');

  const ensureSessionRegistered = async () => {
    if (sessionRegPromiseRef.current) {
      await sessionRegPromiseRef.current;
    }
    const effectiveUid = uid || (user?.id ? String(user.id) : '');
    if (effectiveVendorId && effectiveUid && surveyId) {
      await apiPost('/api/survey-session/register', {
        surveyId,
        vendorId: effectiveVendorId,
        uid: effectiveUid,
        pid: vendorPid || undefined,
      }).catch((e) => console.warn('Survey session registration error:', e));
    } else if (effectivePanelistId && effectiveUid && surveyId) {
      await apiPost('/api/survey-session/register', {
        surveyId,
        panelistId: effectivePanelistId,
        uid: effectiveUid,
        pid: vendorPid || undefined,
      }).catch((e) => console.warn('Panelist session registration error:', e));
    }
  };

  useEffect(() => {
    if (!surveyId) {
      setLoadingSurvey(false);
      return;
    }
    const qs = new URLSearchParams();
    if (effectiveVendorId) qs.set('vendor', effectiveVendorId);
    else if (effectivePanelistId) qs.set('panelist', effectivePanelistId);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    void apiGet<{ survey: Survey }>(`/api/surveys/${surveyId}${suffix}`, getStoredToken())
      .then((d) => setSurvey(d.survey))
      .catch(() => setSurvey(undefined))
      .finally(() => setLoadingSurvey(false));
  }, [surveyId, effectiveVendorId, effectivePanelistId]);

  useEffect(() => {
    if (effectiveVendorId || !paramPanelistId) return;
    storePanelistSession(paramPanelistId, uid);
  }, [effectiveVendorId, paramPanelistId, uid]);

  // Load vendor session on mount and register UID session with backend
  useEffect(() => {
    let active = true;
    if (!effectiveVendorId) {
      setVendorReady(true);
      return;
    }

    setVendorId(effectiveVendorId);
    storeVendorSession(effectiveVendorId, uid, vendorPid);
    setVendorReady(false);

    const initVendor = async () => {
      try {
        const tasks: Promise<unknown>[] = [
          apiGet<{ vendors: Vendor[] }>('/api/vendors')
            .then(({ vendors }) => {
              if (!active) return;
              const vendorData = vendors.find((v) => v.id === effectiveVendorId);
              setVendor(vendorData);
            })
            .catch((e) => console.warn('Vendor lookup error:', e)),
        ];

        if (uid && surveyId) {
          tasks.push(
            apiPost('/api/survey-session/register', {
              surveyId,
              vendorId: effectiveVendorId,
              uid,
              pid: vendorPid || undefined,
            }).catch((e) => console.warn('Survey session registration error:', e))
          );
        }

        await Promise.all(tasks);
      } finally {
        if (active) setVendorReady(true);
      }
    };

    const p = initVendor();
    sessionRegPromiseRef.current = p;

    return () => {
      active = false;
    };
  }, [effectiveVendorId, uid, vendorPid, surveyId]);

  const missingExternalUid = Boolean(
    survey?.isExternal &&
      (!uid || uid.trim() === '') &&
      !(user?.role === 'panelist' && user?.id && !paramPanelistId)
  );

  // Verify IP uniqueness on survey entry before allowing pre-screener / external redirect
  useEffect(() => {
    if (!survey || loadingSurvey || !vendorReady) return;
    if (missingExternalUid) {
      setIpCheckReady(true);
      setIpAllowed(false);
      return;
    }

    let active = true;
    const effectiveUid = uid || (user?.id ? String(user.id) : '');
    void checkSurveyIpEntry({
      surveyId: survey.id,
      stage: 'precheck',
      vendorId: effectiveVendorId,
      panelistId: effectivePanelistId,
      uid: effectiveUid,
      pid: vendorPid,
      authToken: getStoredToken(),
    })
      .then((res) => {
        if (!active) return;
        if (!res.allowed) {
          setIpAllowed(false);
          setIpCheckReady(true);
          redirectBlockedEntry(res, navigate);
          return;
        }
        ipEntryTokenRef.current = res.entryToken || '';
        resolvedEntryLinkRef.current = res.resolvedLink || '';
        setIpAllowed(true);
        setIpCheckReady(true);
      })
      .catch(() => {
        if (!active) return;
        // Fail open only on transient network error so legitimate traffic isn't stranded
        setIpAllowed(true);
        setIpCheckReady(true);
      });

    return () => {
      active = false;
    };
  }, [survey, loadingSurvey, vendorReady, effectiveVendorId, effectivePanelistId, uid, vendorPid, user?.id, navigate, missingExternalUid]);

  // Start tracking for non-vendor users when survey loads
  useEffect(() => {
    if (survey && surveyId && ipCheckReady && ipAllowed && !effectiveVendorId && !vendor && !trackingData) {
      console.log('Starting tracking for pre-screener survey:', survey.title);
      startTracking().catch(error => {
        console.error('Failed to start tracking:', error);
      });
    }
  }, [survey, surveyId, ipCheckReady, ipAllowed, effectiveVendorId, vendor, trackingData]);

  const preScreenerQuestions = survey?.preScreener || [];

  useEffect(() => {
    if (!survey || loadingSurvey || !vendorReady || !ipCheckReady || !ipAllowed) return;
    if ((survey.preScreener?.length ?? 0) > 0) return;

    // Require UID for external surveys before redirecting anywhere
    if (missingExternalUid) {
      return;
    }

    const run = async () => {
      const effectiveUid = uid || (user?.id ? String(user.id) : '');

      // Ensure vendor or panelist session is saved in MongoDB BEFORE redirecting away
      await ensureSessionRegistered();

      if (!survey.isExternal) {
        saveSurveyEntryToken(survey.id, ipEntryTokenRef.current);
        if (vendorId) {
          const params = new URLSearchParams({ vendorId });
          if (effectiveUid) params.set('uid', effectiveUid);
          if (vendorPid) params.set('pid', vendorPid);
          navigate(`/survey/${survey.id}/take?${params.toString()}`, { replace: true });
        } else if (effectivePanelistId) {
          const params = new URLSearchParams({ panelist: effectivePanelistId });
          if (effectiveUid) params.set('uid', effectiveUid);
          if (vendorPid) params.set('pid', vendorPid);
          navigate(`/survey/${survey.id}/take?${params.toString()}`, { replace: true });
        } else {
          navigate(`/survey/${survey.id}/take`, { replace: true });
        }
        return;
      }

      if (vendorId && vendor) {
        try {
          await apiPost(
            '/api/responses',
            {
              surveyId: survey.id,
              vendorId,
              userId: effectiveUid || undefined,
              status: 'complete',
            },
            getStoredToken()
          );
        } catch {
          /* ignore duplicate response errors during testing */
        }
      }

      const rawTargetLink = getTargetExternalLink();
      if (rawTargetLink) {
        const targetLink = resolveExternalSurveyLink(rawTargetLink, effectiveUid);
        window.location.href = targetLink;
        return;
      }

      if (vendorId && vendor?.redirectLinks?.complete) {
        window.location.href = resolveExternalSurveyLink(vendor.redirectLinks.complete, effectiveUid, getEffectiveProjectPid());
        return;
      }

      navigateToDashboard();
    };
    void run();
  }, [survey, loadingSurvey, vendorReady, ipCheckReady, ipAllowed, vendorId, vendor, navigate, user?.id, uid, vendorPid]);

  // Auto-redirect for failed attempts
  useEffect(() => {
    if (result === 'failed') {
      const effectiveUid = uid || (user?.id ? String(user.id) : '');
      const timer = setTimeout(async () => {
        await ensureSessionRegistered();
        const projectPid = getEffectiveProjectPid();
        if (vendor?.redirectLinks?.terminate) {
          // Redirect to vendor terminate URL with UID and PID resolved
          window.location.href = resolveExternalSurveyLink(vendor.redirectLinks.terminate, effectiveUid, projectPid);
        } else if (vendorId) {
          window.location.href = `${API_BASE_URL}/api/redirect?pid=${encodeURIComponent(projectPid)}&uid=${encodeURIComponent(effectiveUid)}&vendorId=${encodeURIComponent(vendorId)}&status=2`;
        } else if (trackingData) {
          // For non-vendor users, use tracking to redirect to result page
          completeTracking('terminated').catch(() => {
            navigateToDashboard();
          });
        } else {
          navigateToDashboard();
        }
      }, 3000); // Auto-redirect after 3 seconds
      return () => clearTimeout(timer);
    }
  }, [result, vendor, vendorId, survey?.id, surveyId, trackingData, completeTracking, navigate, uid, user?.id, vendorPid]);

  if (loadingSurvey || !vendorReady || (survey && !missingExternalUid && (!ipCheckReady || !ipAllowed))) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-periwinkle">
        <div className="w-10 h-10 border-4 border-violet border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!survey) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-periwinkle">
        <PlayfulCard className="p-8 text-center">
          <AlertCircle className="w-16 h-16 text-navy-light mx-auto mb-4" />
          <h2 className="font-outfit font-bold text-2xl text-navy mb-2">Survey Not Found</h2>
          <p className="font-jakarta text-navy-light mb-6">The survey you're looking for doesn't exist.</p>
          <PlayfulButton onClick={navigateToDashboard}>Back to Dashboard</PlayfulButton>
        </PlayfulCard>
      </div>
    );
  }

  // Check if uid is required for external surveys
  // ALWAYS require uid for external surveys (even for logged-in users and vendors)
  console.log('=== UID VALIDATION CHECK ===');
  console.log('survey.isExternal:', survey.isExternal);
  console.log('uid value:', uid);
  console.log('uid is empty?:', !uid || uid.trim() === '');
  console.log('vendorId:', vendorId);
  console.log('user:', user);
  console.log('Should block?:', survey.isExternal && (!uid || uid.trim() === ''));
  console.log('===========================');
  
  if (missingExternalUid) {
    console.log('UID VALIDATION FAILED - Blocking access (uid required for all external surveys)');
    return (
      <div className="min-h-screen flex items-center justify-center bg-periwinkle p-4">
        <PlayfulCard className="p-8 text-center max-w-md">
          <AlertCircle className="w-16 h-16 text-orange-500 mx-auto mb-4" />
          <h2 className="font-outfit font-bold text-2xl text-navy mb-2">User ID Required</h2>
          <p className="font-jakarta text-navy-light mb-4">
            This survey requires a valid user ID (uid) parameter to access.
          </p>
          <div className="bg-yellow/20 border-2 border-navy rounded-2xl p-4 mb-6">
            <p className="font-mono text-sm text-navy mb-2">Expected URL format:</p>
            <p className="font-mono text-xs text-navy-light break-all">
              {window.location.origin}/survey/{surveyId}/precheck?uid=YOUR_USER_ID
            </p>
          </div>
          <p className="font-jakarta text-sm text-navy-light">
            Please contact the survey provider to get the correct link with your user ID.
          </p>
        </PlayfulCard>
      </div>
    );
  }

  if (preScreenerQuestions.length === 0) {
    const effectiveUid = uid || (user?.id ? String(user.id) : '');
    const rawTarget = getTargetExternalLink();
    const targetLink = survey.isExternal && rawTarget ? resolveExternalSurveyLink(rawTarget, effectiveUid) : '';
    return (
      <div className="min-h-screen flex items-center justify-center bg-periwinkle p-4">
        <PlayfulCard className="p-8 text-center max-w-md">
          <div className="w-10 h-10 border-4 border-violet border-t-transparent rounded-full animate-spin mx-auto mb-4" />
          <h2 className="font-outfit font-bold text-2xl text-navy mb-2">Redirecting to Survey...</h2>
          <p className="font-jakarta text-navy-light mb-6">Connecting you to the survey session.</p>
          {targetLink && (
            <PlayfulButton onClick={() => window.location.href = targetLink}>
              Click here if not redirected
            </PlayfulButton>
          )}
        </PlayfulCard>
      </div>
    );
  }

  const currentQuestion = preScreenerQuestions[currentStep];
  const progress = ((currentStep + 1) / preScreenerQuestions.length) * 100;
  const isLastQuestion = currentStep === preScreenerQuestions.length - 1;

  const handleAnswer = (value: string | number | boolean) => {
    const newAnswer: PreScreenerAnswer = {
      questionId: currentQuestion.id,
      value,
    };

    setAnswers((prev) => {
      const existingIndex = prev.findIndex((a) => a.questionId === currentQuestion.id);
      if (existingIndex >= 0) {
        const updated = [...prev];
        updated[existingIndex] = newAnswer;
        return updated;
      }
      return [...prev, newAnswer];
    });
  };

  const getCurrentAnswer = (): string | number | boolean | null => {
    const answer = answers.find((a) => a.questionId === currentQuestion.id);
    return answer?.value ?? null;
  };

  const handleNext = () => {
    if (isLastQuestion) {
      handleSubmit();
    } else {
      setCurrentStep((prev) => prev + 1);
    }
  };

  const handleSubmit = async () => {
    setIsSubmitting(true);
    await new Promise((r) => setTimeout(r, 1000));
    const validation = validatePreScreener(answers, preScreenerQuestions);
    const effectiveUid = uid || (user?.id ? String(user.id) : '');

    if (validation.passed) {
      setResult('passed');
      addToast('🎉 You are eligible for this survey!', 'success');
    } else {
      setResult('failed');
      setFailureMessage(validation.message || 'You do not meet the requirements for this survey');
      addToast('❌ Not eligible for this survey', 'error');

      // Always log the failed attempt, both for vendor and non-vendor users
      try {
        await ensureSessionRegistered();
        await apiPost(
          '/api/responses',
          {
            surveyId: survey.id,
            vendorId: vendorId || undefined,
            userId: effectiveUid || user?.id,
            status: 'terminate',
            preScreenerAnswers: answers,
            failureReason: validation.message || 'Did not meet pre-screener requirements',
          },
          getStoredToken()
        );

        // For non-vendor users, also complete tracking to show result page
        if (!vendorId && !vendor && trackingData) {
          try {
            await completeTracking('terminated');
          } catch (trackingError) {
            console.error('Tracking failed, but response was logged:', trackingError);
            // Fallback to dashboard if tracking fails
            navigate('/dashboard?status=terminated&survey=' + encodeURIComponent(survey?.title || 'survey'));
          }
        }
      } catch (e) {
        addToast(e instanceof Error ? e.message : 'Could not record response', 'error');
      }
    }

    setIsSubmitting(false);
  };

  const handleStartSurvey = async () => {
    console.log('=== PRESCREENER START SURVEY DEBUG ===');
    console.log('Survey title:', survey?.title);
    console.log('Survey isExternal:', survey?.isExternal);
    console.log('Survey has questions:', survey?.questions?.length);
    console.log('Survey link:', survey?.link);
    console.log('Current vendorId:', vendorId);
    console.log('Current vendor:', vendor);
    console.log('UID from URL:', uid);
    console.log('=====================================');

    const effectiveUid = uid || (user?.id ? String(user.id) : '');

    const recordStart = async () => {
      try {
        const data = await apiPost<{ response: any; user?: User }>(
          '/api/responses',
          {
            surveyId: survey!.id,
            vendorId: vendorId || undefined,
            panelistId: effectivePanelistId || undefined,
            userId: effectiveUid || undefined,
            status: 'complete',
            preScreenerAnswers: answers,
          },
          user ? getStoredToken() : undefined
        );
        if (data?.user && setAuthUser) {
          setAuthUser(data.user);
        } else if (refreshUser) {
          await refreshUser().catch(() => {});
        }
        console.log('Response recorded successfully and user refreshed');
      } catch (e) {
        console.error('Failed to record response:', e);
        const msg = e instanceof Error ? e.message : 'Could not record response';
        if (!vendorId || !msg.toLowerCase().includes('already completed')) {
          addToast(msg, 'error');
        }
      }
    };

    if (vendorId) {
      console.log('Vendor flow detected');
      await ensureSessionRegistered();

      if (!survey!.isExternal) {
        saveSurveyEntryToken(survey!.id, ipEntryTokenRef.current);
        // Internal survey: navigate straight into the internal survey with vendorId & uid
        // Do NOT mark response as 'complete' before they finish answering the survey questions
        const params = new URLSearchParams({ vendorId });
        if (effectiveUid) params.set('uid', effectiveUid);
        if (vendorPid) params.set('pid', vendorPid);
        console.log('Vendor internal survey - navigating to internal survey:', `/survey/${survey!.id}/take?${params.toString()}`);
        navigate(`/survey/${survey!.id}/take?${params.toString()}`);
        return;
      }

      await recordStart();
      setShowCelebration(true);
      confetti({
        particleCount: 100,
        spread: 70,
        origin: { y: 0.6 },
        colors: ['#7B61FF', '#FFD6E8', '#FFF2B2', '#D6F5E3'],
      });
      setTimeout(() => {
        const rawTarget = getTargetExternalLink();
        if (rawTarget) {
          // Send respondent to the external survey with ONLY uid (no vendorId exposed)
          const externalLink = resolveExternalSurveyLink(rawTarget, effectiveUid);
          console.log('Redirecting vendor respondent to external survey with uid:', externalLink);
          window.location.href = externalLink;
        } else if (vendor?.redirectLinks?.complete) {
          const completeUrl = resolveExternalSurveyLink(vendor.redirectLinks.complete, effectiveUid, getEffectiveProjectPid());
          console.log('Vendor survey has no external link - redirecting to vendor complete URL:', completeUrl);
          window.location.href = completeUrl;
        } else {
          navigateToDashboard();
        }
      }, 2000);
    } else {
      console.log('Non-vendor flow detected');
      if (effectivePanelistId) {
        await ensureSessionRegistered();
      }
      if (survey!.isExternal) {
        await recordStart();
      }
      setShowCelebration(true);
      confetti({
        particleCount: 100,
        spread: 70,
        origin: { y: 0.6 },
        colors: ['#7B61FF', '#FFD6E8', '#FFF2B2', '#D6F5E3'],
      });
      setTimeout(() => {
        if (!survey!.isExternal) {
          saveSurveyEntryToken(survey!.id, ipEntryTokenRef.current);
          if (effectivePanelistId) {
            const params = new URLSearchParams({ panelist: effectivePanelistId });
            if (effectiveUid) params.set('uid', effectiveUid);
            if (vendorPid) params.set('pid', vendorPid);
            navigate(`/survey/${survey!.id}/take?${params.toString()}`);
          } else {
            navigate(`/survey/${survey!.id}/take`);
          }
        } else {
          const rawTarget = getTargetExternalLink();
          if (rawTarget) {
            console.log('Opening external survey link:', rawTarget);
            const externalLink = resolveExternalSurveyLink(rawTarget, effectiveUid);
            console.log('External link with uid:', externalLink);
            if (effectivePanelistId) {
              window.location.href = externalLink;
            } else {
              window.open(externalLink, '_blank');
              navigateToDashboard();
            }
          } else {
            console.log('No survey link, going to dashboard');
            navigateToDashboard();
          }
        }
      }, 3000);
    }
  };

  const handleVendorTerminateRedirect = async () => {
    const effectiveUid = uid || (user?.id ? String(user.id) : '');
    await ensureSessionRegistered();
    const projectPid = getEffectiveProjectPid();
    if (vendor?.redirectLinks?.terminate) {
      window.location.href = resolveExternalSurveyLink(vendor.redirectLinks.terminate, effectiveUid, projectPid);
    } else if (vendorId) {
      window.location.href = `${API_BASE_URL}/api/redirect?pid=${encodeURIComponent(projectPid)}&uid=${encodeURIComponent(effectiveUid)}&vendorId=${encodeURIComponent(vendorId)}&status=2`;
    } else {
      navigateToDashboard();
    }
  };

  const hidePointsReward = Boolean(
    vendorId ||
      effectivePanelistId ||
      user?.role === 'panelist' ||
      survey.visibility === 'vendors_only' ||
      survey.visibility === 'panelist_only'
  );

  // Render celebration screen
  if (showCelebration) {
    return (
      <div className="relative min-h-screen w-full overflow-hidden bg-periwinkle flex items-center justify-center p-4">
        <DotGrid className="fixed inset-0" />
        <DecorativeBlob variant="yellow" size="lg" className="left-[15%] top-[15%] opacity-50 animate-float" />
        <DecorativeBlob variant="pink" size="lg" className="right-[15%] bottom-[15%] opacity-50 animate-float animation-delay-500" />
        <DecorativeBlob variant="green" size="md" className="left-[10%] bottom-[20%] opacity-40 animate-float animation-delay-300" />
        <DecorativeBlob variant="lavender" size="md" className="right-[10%] top-[20%] opacity-40 animate-float animation-delay-700" />

        <PlayfulCard className="relative z-10 w-full max-w-md p-8 text-center animate-bounce-in">
          <div className="flex justify-center mb-6">
            <div className="relative">
              <IconCircle variant="yellow" size="xl" className="animate-pulse-soft">
                <PartyPopper className="w-10 h-10" />
              </IconCircle>
              {!hidePointsReward && (
                <div className="absolute -top-2 -right-2">
                  <IconCircle variant="violet" size="sm">
                    <Coins className="w-4 h-4" />
                  </IconCircle>
                </div>
              )}
            </div>
          </div>

          <h2 className="font-outfit font-bold text-3xl text-navy mb-3">
            {hidePointsReward ? 'Redirecting to Survey' : '🎉 Congratulations!'}
          </h2>

          {!hidePointsReward ? (
            <>
              <p className="font-jakarta text-navy-light mb-6">
                You're all set to earn{' '}
                <span className="font-outfit font-bold text-violet">{survey.pointsReward} points</span>!
              </p>

              <div className="flex items-center justify-center gap-2 mb-6 p-4 bg-yellow/30 border-2 border-navy rounded-2xl">
                <Coins className="w-6 h-6 text-violet" />
                <span className="font-outfit font-bold text-2xl text-violet">+{survey.pointsReward}</span>
                <span className="font-jakarta text-navy-light">points</span>
              </div>
            </>
          ) : (
            <p className="font-jakarta text-navy-light mb-6">
              You meet all the requirements! Connecting you to the survey now.
            </p>
          )}

          <div className="flex items-center justify-center gap-2">
            <div className="w-3 h-3 bg-violet rounded-full animate-bounce" />
            <div className="w-3 h-3 bg-pink rounded-full animate-bounce animation-delay-100" />
            <div className="w-3 h-3 bg-yellow rounded-full animate-bounce animation-delay-200" />
          </div>

          <p className="font-jakarta text-sm text-navy-light mt-4">
            Redirecting you to the survey...
          </p>
        </PlayfulCard>
      </div>
    );
  }

  // Render result screen - PASSED
  if (result === 'passed') {
    return (
      <div className="relative min-h-screen w-full overflow-hidden bg-periwinkle flex items-center justify-center p-4">
        <DotGrid className="fixed inset-0" />
        <DecorativeBlob variant="green" size="md" className="left-[10%] top-[20%] opacity-40" />
        <DecorativeBlob variant="yellow" size="md" className="right-[10%] bottom-[20%] opacity-40" />

        <PlayfulCard className="relative z-10 w-full max-w-md p-8 text-center animate-bounce-in">
          <div className="flex justify-center mb-6">
            <IconCircle variant="green" size="xl">
              <Check className="w-10 h-10" />
            </IconCircle>
          </div>

          <h2 className="font-outfit font-bold text-2xl md:text-3xl text-navy mb-3">
            🎉 You're Eligible!
          </h2>

          <p className="font-jakarta text-navy-light mb-6">
            {hidePointsReward
              ? 'Great news! You meet all the requirements for this survey. Click below to continue.'
              : `Great news! You meet all the requirements for this survey. Click below to start earning ${survey.pointsReward} points!`}
          </p>

          {!hidePointsReward ? (
            <div className="flex items-center justify-center gap-2 mb-6 p-4 bg-yellow/30 border-2 border-navy rounded-2xl">
              <Coins className="w-5 h-5 text-violet" />
              <span className="font-outfit font-bold text-violet">+{survey.pointsReward} points</span>
              <span className="font-jakarta text-sm text-navy-light">• {survey.timeEstimate} min</span>
            </div>
          ) : (
            <div className="flex items-center justify-center gap-2 mb-6 p-3 bg-periwinkle/60 border-2 border-navy/20 rounded-2xl">
              <span className="font-jakarta text-sm text-navy-light">Estimated time: {survey.timeEstimate} min</span>
            </div>
          )}



          <div className="space-y-3">
            <PlayfulButton
              variant="primary"
              className="w-full"
              rightIcon={<ExternalLink className="w-5 h-5" />}
              onClick={handleStartSurvey}
            >
              Start Survey Now
            </PlayfulButton>

            <PlayfulButton variant="secondary" className="w-full" onClick={navigateToDashboard}>
              Back to Dashboard
            </PlayfulButton>
          </div>
        </PlayfulCard>
      </div>
    );
  }

  // Render result screen - FAILED
  if (result === 'failed') {
    return (
      <div className="relative min-h-screen w-full overflow-hidden bg-periwinkle flex items-center justify-center p-4">
        <DotGrid className="fixed inset-0" />
        <DecorativeBlob variant="pink" size="md" className="left-[10%] top-[20%] opacity-40" />
        <DecorativeBlob variant="lavender" size="md" className="right-[10%] bottom-[20%] opacity-40" />

        <PlayfulCard className="relative z-10 w-full max-w-md p-8 text-center animate-bounce-in">
          <div className="flex justify-center mb-6">
            <IconCircle variant="pink" size="xl">
              <X className="w-10 h-10" />
            </IconCircle>
          </div>

          <h2 className="font-outfit font-bold text-2xl md:text-3xl text-navy mb-3">
            ❌ Not Eligible
          </h2>

          <p className="font-jakarta text-navy-light mb-6">{failureMessage}</p>

          <div className="p-4 bg-pink/30 border-2 border-navy rounded-2xl mb-6">
            <p className="font-jakarta text-sm text-navy">
              Don't worry! Check out other available surveys that might be a better match for you.
            </p>
          </div>

          {(vendor || vendorId) ? (
            <>
              <p className="font-mono text-xs text-navy-light mb-4">
                You'll be redirected back to {vendor?.name || 'vendor'} in 3 seconds...
              </p>
              <div className="flex items-center justify-center gap-2 mb-4">
                <div className="w-2 h-2 bg-violet rounded-full animate-bounce" />
                <div className="w-2 h-2 bg-pink rounded-full animate-bounce animation-delay-100" />
                <div className="w-2 h-2 bg-yellow rounded-full animate-bounce animation-delay-200" />
              </div>
            </>
          ) : (
            <>
              <p className="font-mono text-xs text-navy-light mb-4">
                Redirecting you to result page in 3 seconds...
              </p>
              <div className="flex items-center justify-center gap-2 mb-4">
                <div className="w-2 h-2 bg-violet rounded-full animate-bounce" />
                <div className="w-2 h-2 bg-pink rounded-full animate-bounce animation-delay-100" />
                <div className="w-2 h-2 bg-yellow rounded-full animate-bounce animation-delay-200" />
              </div>
            </>
          )}

          <div className="space-y-3">
            {(vendor || vendorId) ? (
              <>
                <PlayfulButton variant="primary" className="w-full" onClick={handleVendorTerminateRedirect}>
                  Return to {vendor?.name || 'Vendor'} Now
                </PlayfulButton>
                <p className="font-mono text-xs text-navy-light text-center">
                  Auto-redirecting in 3 seconds...
                </p>
              </>
            ) : (
              <>
                <PlayfulButton variant="primary" className="w-full" onClick={() => {
                  if (trackingData) {
                    completeTracking('terminated').catch(() => {
                      navigateToDashboard();
                    });
                  } else {
                    navigateToDashboard();
                  }
                }}>
                  View Result Page Now
                </PlayfulButton>
                <p className="font-mono text-xs text-navy-light text-center">
                  Auto-redirecting to result page in 3 seconds...
                </p>
              </>
            )}
          </div>
        </PlayfulCard>
      </div>
    );
  }

  // Render pre-screener form (existing code - unchanged)
  return (
    <div className="relative min-h-screen w-full overflow-hidden bg-periwinkle">
      {/* Background */}
      <DotGrid className="fixed inset-0" />
      <DecorativeBlob variant="pink" size="sm" className="right-[10%] top-[15%] opacity-40" />
      <DecorativeBlob variant="yellow" size="sm" className="left-[8%] bottom-[15%] opacity-40" />

      {/* Navigation */}
      <nav className="relative z-10 w-full px-4 sm:px-6 lg:px-8 py-4 bg-white/80 backdrop-blur-sm border-b-2 border-navy/10">
        <div className="max-w-2xl mx-auto flex items-center justify-between gap-2">
          <button
            onClick={navigateToDashboard}
            className="flex items-center gap-2 px-3 py-2 bg-white border-2 border-navy rounded-pill hover:bg-periwinkle transition-colors shrink-0"
          >
            <ArrowLeft className="w-4 h-4 text-navy" />
            <span className="font-jakarta font-medium text-sm text-navy hidden sm:block">Back</span>
          </button>

          <div className="flex items-center justify-center flex-1 min-w-0 px-1">
            <button type="button" onClick={() => navigate('/')} className="min-w-0" aria-label="Survey Panel Go home">
              <BrandLogo size="sm" className="max-h-8 sm:max-h-9 mx-auto" />
            </button>
          </div>

          {!hidePointsReward ? (
            <div className="flex items-center gap-2 px-3 py-2 bg-yellow border-2 border-navy rounded-pill shrink-0">
              <Coins className="w-4 h-4 text-navy" />
              <span className="font-outfit font-bold text-sm text-navy">+{survey.pointsReward}</span>
            </div>
          ) : (
            <div className="w-16 shrink-0" />
          )}
        </div>
      </nav>

      {/* Main Content */}
      <main className="relative z-10 px-4 sm:px-6 lg:px-8 py-8">
        <div className="max-w-2xl mx-auto">
          {/* Header */}
          <div className="mb-6">
            <div className="flex items-center gap-2 mb-3">
              <IconCircle variant="violet" size="sm">
                <Shield className="w-4 h-4" />
              </IconCircle>
              <PlayfulBadge variant="violet" size="sm">
                Pre-Screener
              </PlayfulBadge>
              {vendor && (
                <PlayfulBadge variant="lavender" size="sm">
                  via {vendor.name}
                </PlayfulBadge>
              )}
            </div>
            <h1 className="font-outfit font-bold text-2xl md:text-3xl text-navy mb-2">{survey.title}</h1>
            <p className="font-jakarta text-navy-light">
              Please answer a few quick questions to check your eligibility
            </p>
          </div>

          {/* Progress */}
          <div className="mb-8">
            <div className="flex items-center justify-between mb-2">
              <span className="font-mono text-sm text-navy-light">
                Question {currentStep + 1} of {preScreenerQuestions.length}
              </span>
              <span className="font-mono text-sm text-navy-light">{Math.round(progress)}%</span>
            </div>
            <PlayfulProgress value={currentStep + 1} max={preScreenerQuestions.length} variant="violet" size="md" />
          </div>

          {/* Question Card */}
          <PlayfulCard className="p-6 md:p-8">
            <div className="space-y-6">
              {/* Question */}
              <div>
                <h2 className="font-outfit font-bold text-xl md:text-2xl text-navy">
                  {currentQuestion.question}
                </h2>
                <span className="inline-block mt-2 font-mono text-xs text-violet">* Required</span>
              </div>

              {/* Answer Input */}
              <div className="space-y-3">
                {currentQuestion.type === 'number' && (
                  <input
                    type="number"
                    value={(getCurrentAnswer() as string) || ''}
                    onChange={(e) => handleAnswer(Number(e.target.value))}
                    placeholder="Enter a number..."
                    className="w-full px-4 py-3 bg-white border-2 border-navy rounded-2xl font-jakarta text-base text-navy placeholder:text-navy/50 focus:outline-none focus:shadow-[4px_4px_0_#7B61FF] transition-all"
                  />
                )}

                {currentQuestion.type === 'text' && (
                  <input
                    type="text"
                    value={(getCurrentAnswer() as string) || ''}
                    onChange={(e) => handleAnswer(e.target.value)}
                    placeholder="Type your answer..."
                    className="w-full px-4 py-3 bg-white border-2 border-navy rounded-2xl font-jakarta text-base text-navy placeholder:text-navy/50 focus:outline-none focus:shadow-[4px_4px_0_#7B61FF] transition-all"
                  />
                )}

                {currentQuestion.type === 'mcq' && Array.isArray(currentQuestion.value) && (
                  <div className="space-y-3">
                    {currentQuestion.value.map((option: string) => (
                      <button
                        key={option}
                        onClick={() => handleAnswer(option)}
                        className={`w-full flex items-center gap-4 p-4 border-2 border-navy rounded-2xl transition-all ${getCurrentAnswer() === option
                          ? 'bg-violet text-white shadow-hard'
                          : 'bg-white hover:bg-periwinkle'
                          }`}
                      >
                        <div
                          className={`w-6 h-6 border-2 border-navy rounded-full flex items-center justify-center ${getCurrentAnswer() === option ? 'bg-white' : 'bg-white'
                            }`}
                        >
                          {getCurrentAnswer() === option && <div className="w-3 h-3 bg-violet rounded-full" />}
                        </div>
                        <span
                          className={`font-jakarta text-left flex-1 ${getCurrentAnswer() === option ? 'text-white' : 'text-navy'
                            }`}
                        >
                          {option}
                        </span>
                        {getCurrentAnswer() === option && <Check className="w-5 h-5 text-white" />}
                      </button>
                    ))}
                  </div>
                )}

                {currentQuestion.type === 'boolean' && (
                  <div className="space-y-3">
                    {[
                      { label: 'Yes', value: true },
                      { label: 'No', value: false },
                    ].map((option) => (
                      <button
                        key={String(option.value)}
                        onClick={() => handleAnswer(option.value)}
                        className={`w-full flex items-center gap-4 p-4 border-2 border-navy rounded-2xl transition-all ${getCurrentAnswer() === option.value
                          ? 'bg-violet text-white shadow-hard'
                          : 'bg-white hover:bg-periwinkle'
                          }`}
                      >
                        <div
                          className={`w-6 h-6 border-2 border-navy rounded-full flex items-center justify-center ${getCurrentAnswer() === option.value ? 'bg-white' : 'bg-white'
                            }`}
                        >
                          {getCurrentAnswer() === option.value && <div className="w-3 h-3 bg-violet rounded-full" />}
                        </div>
                        <span
                          className={`font-jakarta text-left flex-1 ${getCurrentAnswer() === option.value ? 'text-white' : 'text-navy'
                            }`}
                        >
                          {option.label}
                        </span>
                        {getCurrentAnswer() === option.value && <Check className="w-5 h-5 text-white" />}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Navigation */}
              <div className="flex items-center justify-between pt-4">
                <button
                  onClick={() => setCurrentStep((prev) => Math.max(0, prev - 1))}
                  disabled={currentStep === 0}
                  className="px-4 py-2 font-jakarta font-medium text-navy hover:text-violet disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  Previous
                </button>

                <PlayfulButton
                  variant="primary"
                  onClick={handleNext}
                  disabled={getCurrentAnswer() === null || isSubmitting}
                  isLoading={isSubmitting}
                >
                  {isLastQuestion ? 'Check Eligibility' : 'Next Question'}
                </PlayfulButton>
              </div>
            </div>
          </PlayfulCard>

          {/* Info */}
          <div className="mt-6 flex items-start gap-3 p-4 bg-white/50 border-2 border-navy/10 rounded-2xl">
            <IconCircle variant="yellow" size="sm">
              <AlertCircle className="w-4 h-4" />
            </IconCircle>
            <div>
              <p className="font-jakarta text-sm text-navy">
                <span className="font-semibold">Why pre-screening?</span> We want to make sure you're a good fit for
                this survey. This helps us provide better surveys and rewards for everyone!
              </p>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};

export default PreScreenerPage;
