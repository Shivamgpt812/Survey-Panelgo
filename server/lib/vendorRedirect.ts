/**
 * Shared helpers for vendor redirect placeholder substitution and PID extraction.
 */

export function isPlaceholderToken(val: string): boolean {
  const v = val.replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
  return (
    !v ||
    /^(x{2,}\d*|\[.*|[\{%].*|###.*###|%%.*%%|your_?(?:user_?|project_?)?id|identifier|project_?id|auto_\d+)$/i.test(v)
  );
}

export function extractPidFromSurveyDoc(linkedSurvey: any, fallbackSurveyId = ''): string {
  if (!linkedSurvey) return fallbackSurveyId;
  if (linkedSurvey.pid && !isPlaceholderToken(String(linkedSurvey.pid))) {
    return String(linkedSurvey.pid).trim();
  }
  const candidateLinks: string[] = [];
  if (linkedSurvey.link) candidateLinks.push(String(linkedSurvey.link).trim());
  if (Array.isArray(linkedSurvey.countryLinks)) {
    for (const row of linkedSurvey.countryLinks) {
      if (row?.link) candidateLinks.push(String(row.link).trim());
    }
  }
  for (const raw of candidateLinks) {
    try {
      const extUrl = new URL(raw);
      const candidate =
        extUrl.searchParams.get('projectid') ||
        extUrl.searchParams.get('project_id') ||
        extUrl.searchParams.get('gid') ||
        extUrl.searchParams.get('pid') ||
        '';
      if (candidate && !isPlaceholderToken(candidate)) {
        return candidate.trim();
      }
    } catch {
      /* ignore invalid survey URL */
    }
  }
  return fallbackSurveyId || (linkedSurvey._id ? String(linkedSurvey._id) : '');
}

export function buildVendorRedirectUrl(
  rawVendorUrl: string,
  rawUid: string,
  resolvedPid: string
): string {
  let finalVendorUrl = rawVendorUrl.replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
  if (!finalVendorUrl) return '';
  if (!/^https?:\/\//i.test(finalVendorUrl)) {
    finalVendorUrl = `https://${finalVendorUrl}`;
  }

  const uidVal = rawUid.replace(/[\u200B-\u200D\uFEFF]/g, '').trim();

  const pidPlaceholderRegex =
    /\[#?(pid|prid|project_id|projectid)#?\]|\{(pid|prid|project_id|projectid)\}|###(PID|PRID|PROJECT_ID)###|%%(PID|PRID|PROJECT_ID)%%/gi;
  const replacedPid = resolvedPid
    ? finalVendorUrl.replace(pidPlaceholderRegex, encodeURIComponent(resolvedPid))
    : finalVendorUrl;
  const hadPidPlaceholder = replacedPid !== finalVendorUrl;
  finalVendorUrl = replacedPid;

  const uidPlaceholderRegex =
    /\[#?(identifier|uid|user_id|userid|id|rid|respid|click_id|clickid|respondent_id|participant_id|value)#?\]|\{(identifier|uid|user_id|userid|id|rid|respid|click_id|clickid|respondent_id|participant_id|value)\}|###(UID|USER_ID|IDENTIFIER|RID)###|%%(UID|USER_ID|IDENTIFIER|RID)%%/gi;
  const replacedUid = finalVendorUrl.replace(uidPlaceholderRegex, encodeURIComponent(uidVal));
  const hadUidPlaceholder = replacedUid !== finalVendorUrl;
  finalVendorUrl = replacedUid;

  try {
    const parsed = new URL(finalVendorUrl);

    if (uidVal) {
      const targetUidKeys = [
        'uid',
        'user_id',
        'userid',
        'rid',
        'respid',
        'id',
        'user',
        'participant_id',
        'respondent_id',
        'subid',
      ];
      let foundUid = false;
      for (const [actualKey, rawCur] of Array.from(parsed.searchParams.entries())) {
        if (targetUidKeys.includes(actualKey.toLowerCase())) {
          foundUid = true;
          const cur = rawCur.replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
          if (!cur || cur === uidVal || isPlaceholderToken(cur) || !hadUidPlaceholder) {
            parsed.searchParams.set(actualKey, uidVal);
          } else {
            parsed.searchParams.set(actualKey, cur);
          }
        }
      }
      if (!foundUid && !hadUidPlaceholder) {
        parsed.searchParams.set('uid', uidVal);
      }
    }

    if (resolvedPid) {
      const targetPidKeys = ['pid', 'prid', 'project_id', 'projectid'];
      for (const [actualKey, rawCur] of Array.from(parsed.searchParams.entries())) {
        if (targetPidKeys.includes(actualKey.toLowerCase())) {
          const cur = rawCur.replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
          if (!cur || cur === resolvedPid || isPlaceholderToken(cur) || hadPidPlaceholder) {
            parsed.searchParams.set(actualKey, resolvedPid);
          }
        }
      }
    }

    finalVendorUrl = parsed.toString();
  } catch {
    if (!hadUidPlaceholder && uidVal) {
      finalVendorUrl = finalVendorUrl.replace(/\[identifier\]/gi, encodeURIComponent(uidVal));
    }
    if (!hadPidPlaceholder && resolvedPid) {
      finalVendorUrl = finalVendorUrl.replace(/PROJECT_ID/gi, encodeURIComponent(resolvedPid));
    }
  }

  return finalVendorUrl;
}
