/**
 * Injects or replaces the respondent UID / identifier in an external survey link or vendor redirect link.
 * 
 * Handles:
 * 1. Template placeholders: [identifier], [uid], [UID], [user_id], [userid], [id], [rid], [respid], [click_id], [clickid], [pid], {uid}, ###UID###, %%UID%%, etc.
 * 2. Pre-existing query parameters like ?uid=[identifier], ?uid=, ?user_id=, ?rid=, etc. ensuring no duplicate query parameters are created.
 * 3. Appending ?uid=<cleanUid> or &uid=<cleanUid> cleanly if no placeholder/param exists.
 */
export function resolveExternalSurveyLink(
  rawLink: string,
  respondentUid?: string | null,
  projectPid?: string | null
): string {
  if (!rawLink || typeof rawLink !== 'string') return '';
  let processed = rawLink.replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
  if (!processed.startsWith('/') && !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(processed)) {
    processed = `https://${processed}`;
  }

  const cleanUid = (respondentUid || '').replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
  const cleanPid = (projectPid || '').replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
  if (!cleanUid && !cleanPid) return processed;

  // Replace transaction_id placeholders if present
  if (cleanUid) {
    processed = processed.replace(/\[#?transaction_id#?\]|\{transaction_id\}/gi, encodeURIComponent(`${cleanUid}_${Date.now()}`));
  }

  // When projectPid is explicitly provided (e.g. vendor redirect URL), resolve PID placeholders separately first
  let hadPidPlaceholder = false;
  if (cleanPid) {
    const pidPlaceholderRegex = /\[#?(pid|prid|project_id|projectid)#?\]|\{(pid|prid|project_id|projectid)\}|###(PID|PRID|PROJECT_ID)###|%%(PID|PRID|PROJECT_ID)%%/gi;
    const replacedPid = processed.replace(pidPlaceholderRegex, encodeURIComponent(cleanPid));
    hadPidPlaceholder = replacedPid !== processed;
    processed = replacedPid;
  }

  // 1. Replace bracketed/template UID placeholders across the entire URL string (case-insensitive)
  let hadPlaceholderMatch = false;
  if (cleanUid) {
    const placeholderRegex = cleanPid
      ? /\[#?(identifier|uid|user_id|userid|id|rid|respid|click_id|clickid|respondent_id|participant_id|value)#?\]|\{(identifier|uid|user_id|userid|id|rid|respid|click_id|clickid|respondent_id|participant_id|value)\}|###(UID|USER_ID|IDENTIFIER|RID)###|%%(UID|USER_ID|IDENTIFIER|RID)%%/gi
      : /\[#?(identifier|uid|user_id|userid|id|rid|respid|click_id|clickid|pid|respondent_id|participant_id|value)#?\]|\{(identifier|uid|user_id|userid|id|rid|respid|click_id|clickid|pid|respondent_id|participant_id|value)\}|###(UID|USER_ID|IDENTIFIER|RID)###|%%(UID|USER_ID|IDENTIFIER|RID)%%/gi;

    const replaced = processed.replace(placeholderRegex, encodeURIComponent(cleanUid));
    hadPlaceholderMatch = replaced !== processed;
    processed = replaced;
  }

  const isPlaceholderValue = (val: string) => {
    const v = val.replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
    return (
      !v ||
      (cleanUid && v === cleanUid) ||
      (cleanPid && v === cleanPid) ||
      /^(x{2,}\d*|\[.*|[\{%].*|###.*###|%%.*%%|your_?(?:user_?|project_?)?id|identifier|project_?id)$/i.test(v)
    );
  };

  // 2. Parse URL and ensure query parameters are properly sanitized and set without duplicates
  try {
    const isAbsolute = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(processed);
    const parsed = new URL(processed, isAbsolute ? undefined : 'https://placeholder.local');
    const params = parsed.searchParams;

    // List of standard respondent parameter names in order of priority
    const targetParamKeys = ['uid', 'user_id', 'userid', 'rid', 'respid', 'id', 'user', 'participant_id', 'respondent_id', 'subid'];

    let foundExistingParam = false;
    if (cleanUid) {
      for (const [actualKey, rawVal] of Array.from(params.entries())) {
        if (targetParamKeys.includes(actualKey.toLowerCase())) {
          foundExistingParam = true;
          const cleanVal = rawVal.replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
          if (isPlaceholderValue(cleanVal) || !hadPlaceholderMatch) {
            params.set(actualKey, cleanUid);
          } else {
            params.set(actualKey, cleanVal);
          }
        }
      }

      // Some survey providers (e.g. Worldwide Research) pass respondent ID via ?pid= (when project is ?gid=)
      if (!cleanPid && !foundExistingParam && !hadPlaceholderMatch) {
        for (const [actualKey, rawVal] of Array.from(params.entries())) {
          if (actualKey.toLowerCase() === 'pid' && isPlaceholderValue(rawVal)) {
            foundExistingParam = true;
            params.set(actualKey, cleanUid);
          }
        }
      }

      if (!foundExistingParam && !hadPlaceholderMatch) {
        params.set('uid', cleanUid);
      }
    }

    if (cleanPid) {
      const targetPidKeys = ['pid', 'prid', 'project_id', 'projectid'];
      for (const [actualKey, rawVal] of Array.from(params.entries())) {
        if (targetPidKeys.includes(actualKey.toLowerCase())) {
          const cleanVal = rawVal.replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
          if (isPlaceholderValue(cleanVal) || hadPidPlaceholder) {
            params.set(actualKey, cleanPid);
          }
        }
      }
    }

    if (isAbsolute) {
      return parsed.toString();
    } else {
      return `${parsed.pathname}${parsed.search}${parsed.hash}`;
    }
  } catch (err) {
    console.warn('URL parsing fallback in resolveExternalSurveyLink:', err);
    if (cleanUid && !hadPlaceholderMatch) {
      if (/[?&]uid=(?:\[[^\]]*\]|[^&]*)?/i.test(processed)) {
        processed = processed.replace(/([?&]uid=)(?:\[[^\]]*\]|[^&]*)?/i, `$1${encodeURIComponent(cleanUid)}`);
      } else {
        const sep = processed.includes('?') ? '&' : '?';
        processed = `${processed}${sep}uid=${encodeURIComponent(cleanUid)}`;
      }
    }
    return processed;
  }
}
