import { apiPost } from '@/lib/api';

export interface SurveyEntryCheckResult {
  allowed: boolean;
  entryToken?: string;
  terminated?: boolean;
  quotaFull?: boolean;
  securityTerminated?: boolean;
  blockedReason?: 'country' | 'duplicate_ip' | 'duplicate_uid' | 'quota_full';
  hasVendorRedirect?: boolean;
  redirectUrl?: string;
  ipAddress?: string;
  pid?: string;
  uid?: string;
}

export function redirectBlockedEntry(
  res: SurveyEntryCheckResult,
  navigate: (to: string, opts?: { replace?: boolean }) => void
): void {
  if (res.hasVendorRedirect && res.redirectUrl) {
    window.location.href = res.redirectUrl;
    return;
  }
  if (res.quotaFull || res.blockedReason === 'quota_full') {
    navigate('/survey-result/quota-full', { replace: true });
    return;
  }
  if (res.terminated || res.blockedReason === 'duplicate_uid') {
    navigate('/survey-result/terminated', { replace: true });
    return;
  }
  navigate('/survey-result/security', { replace: true });
}

const ENTRY_STORAGE_PREFIX = 'surveypanelgo_entry_';
// Cache per-URL check in memory so React 18 StrictMode double-mounts only fire one check request.
const inFlightEntryChecks = new Map<string, Promise<SurveyEntryCheckResult>>();

export function saveSurveyEntryToken(surveyId: string, entryToken?: string): void {
  if (!surveyId || !entryToken) return;
  try {
    sessionStorage.setItem(`${ENTRY_STORAGE_PREFIX}${surveyId}`, entryToken);
  } catch {
    /* ignore storage failures */
  }
}

export function consumeSurveyEntryToken(surveyId: string): string {
  if (!surveyId) return '';
  try {
    const key = `${ENTRY_STORAGE_PREFIX}${surveyId}`;
    const val = sessionStorage.getItem(key) || '';
    if (val) sessionStorage.removeItem(key);
    return val;
  } catch {
    return '';
  }
}

export function checkSurveyIpEntry(params: {
  surveyId: string;
  stage: 'precheck' | 'take';
  vendorId?: string | null;
  panelistId?: string | null;
  uid?: string | null;
  pid?: string | null;
  authToken?: string | null;
}): Promise<SurveyEntryCheckResult> {
  const { surveyId, stage, vendorId, panelistId, uid, pid, authToken } = params;
  const hrefKey = typeof window !== 'undefined' ? window.location.href : surveyId;
  const cacheKey = `${stage}|${surveyId}|${hrefKey}`;

  const cached = inFlightEntryChecks.get(cacheKey);
  if (cached) return cached;

  const entryToken = stage === 'take' ? consumeSurveyEntryToken(surveyId) : '';

  const promise = apiPost<SurveyEntryCheckResult>(
    `/api/surveys/${surveyId}/entry-check`,
    {
      vendorId: vendorId || undefined,
      panelistId: panelistId || undefined,
      uid: uid || undefined,
      pid: pid || undefined,
      entryToken: entryToken || undefined,
    },
    authToken || undefined
  ).catch((err) => {
    inFlightEntryChecks.delete(cacheKey);
    throw err;
  });

  inFlightEntryChecks.set(cacheKey, promise);
  return promise;
}
