/**
 * Injects or replaces the respondent UID / identifier in an external survey link or vendor redirect link.
 * 
 * Handles:
 * 1. Template placeholders: [identifier], [uid], [UID], [user_id], [userid], [id], [rid], [respid], [click_id], [clickid], [pid], {uid}, ###UID###, %%UID%%, etc.
 * 2. Pre-existing query parameters like ?uid=[identifier], ?uid=, ?user_id=, ?rid=, etc. ensuring no duplicate query parameters are created.
 * 3. Appending ?uid=<cleanUid> or &uid=<cleanUid> cleanly if no placeholder/param exists.
 */
export function resolveExternalSurveyLink(rawLink: string, respondentUid?: string | null): string {
  if (!rawLink || typeof rawLink !== 'string') return '';
  let processed = rawLink.replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
  if (!processed.startsWith('/') && !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(processed)) {
    processed = `https://${processed}`;
  }

  const cleanUid = (respondentUid || '').replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
  if (!cleanUid) return processed;

  // Replace transaction_id placeholders if present
  processed = processed.replace(/\[#?transaction_id#?\]|\{transaction_id\}/gi, encodeURIComponent(`${cleanUid}_${Date.now()}`));

  // 1. Replace bracketed/template UID placeholders across the entire URL string (case-insensitive)
  const placeholderRegex = /\[#?(identifier|uid|user_id|userid|id|rid|respid|click_id|clickid|pid|respondent_id|participant_id|value)#?\]|\{(identifier|uid|user_id|userid|id|rid|respid|click_id|clickid|pid|respondent_id|participant_id|value)\}|###(UID|USER_ID|IDENTIFIER|RID)###|%%(UID|USER_ID|IDENTIFIER|RID)%%/gi;

  const replaced = processed.replace(placeholderRegex, encodeURIComponent(cleanUid));
  const hadPlaceholderMatch = replaced !== processed;
  processed = replaced;

  const isPlaceholderValue = (val: string) => {
    const v = val.replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
    return (
      !v ||
      v === cleanUid ||
      /^(x{2,}\d*|\[.*|[\{%].*|###.*###|%%.*%%|your_?(?:user_?)?id|identifier)$/i.test(v)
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
    if (!foundExistingParam && !hadPlaceholderMatch) {
      for (const [actualKey, rawVal] of Array.from(params.entries())) {
        if (actualKey.toLowerCase() === 'pid' && isPlaceholderValue(rawVal)) {
          foundExistingParam = true;
          params.set(actualKey, cleanUid);
        }
      }
    }

    // If no specific respondent parameter was found in query params and no placeholder was replaced,
    // inject 'uid' as a query parameter
    if (!foundExistingParam && !hadPlaceholderMatch) {
      params.set('uid', cleanUid);
    }

    if (isAbsolute) {
      return parsed.toString();
    } else {
      return `${parsed.pathname}${parsed.search}${parsed.hash}`;
    }
  } catch (err) {
    console.warn('URL parsing fallback in resolveExternalSurveyLink:', err);
    if (!hadPlaceholderMatch) {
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
