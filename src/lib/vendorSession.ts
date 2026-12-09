const VENDOR_SESSION_KEY = 'surveyrewards_vendor';
const VENDOR_UID_KEY = 'surveyrewards_vendor_uid';
const VENDOR_PID_KEY = 'surveyrewards_vendor_pid';
const VENDOR_FLOW_KEY = 'surveypanelgo_vendor_flow';

export function storeVendorSession(vendorId: string, uid?: string | null, pid?: string | null): void {
  sessionStorage.setItem(VENDOR_SESSION_KEY, vendorId);
  sessionStorage.setItem(VENDOR_FLOW_KEY, 'true');
  if (uid && uid.trim()) {
    sessionStorage.setItem(VENDOR_UID_KEY, uid.trim());
  }
  if (pid && pid.trim()) {
    sessionStorage.setItem(VENDOR_PID_KEY, pid.trim());
  }
}

export function getVendorSession(): string | null {
  if (sessionStorage.getItem(VENDOR_FLOW_KEY) === 'true') {
    return sessionStorage.getItem(VENDOR_SESSION_KEY);
  }
  return null;
}

export function getVendorUid(): string | null {
  if (sessionStorage.getItem(VENDOR_FLOW_KEY) === 'true') {
    return sessionStorage.getItem(VENDOR_UID_KEY);
  }
  return null;
}

export function getVendorPid(): string | null {
  if (sessionStorage.getItem(VENDOR_FLOW_KEY) === 'true') {
    return sessionStorage.getItem(VENDOR_PID_KEY);
  }
  return null;
}

export function clearVendorSession(): void {
  sessionStorage.removeItem(VENDOR_SESSION_KEY);
  sessionStorage.removeItem(VENDOR_UID_KEY);
  sessionStorage.removeItem(VENDOR_PID_KEY);
  sessionStorage.removeItem(VENDOR_FLOW_KEY);
}

const PANELIST_SESSION_KEY = 'surveyrewards_panelist';
const PANELIST_UID_KEY = 'surveyrewards_panelist_uid';
const PANELIST_FLOW_KEY = 'surveypanelgo_panelist_flow';

export function storePanelistSession(panelistId: string, uid?: string | null): void {
  sessionStorage.setItem(PANELIST_SESSION_KEY, panelistId);
  sessionStorage.setItem(PANELIST_FLOW_KEY, 'true');
  if (uid && uid.trim()) {
    sessionStorage.setItem(PANELIST_UID_KEY, uid.trim());
  }
}

export function getPanelistSession(): string | null {
  if (sessionStorage.getItem(PANELIST_FLOW_KEY) === 'true') {
    return sessionStorage.getItem(PANELIST_SESSION_KEY);
  }
  return null;
}

export function getPanelistUid(): string | null {
  if (sessionStorage.getItem(PANELIST_FLOW_KEY) === 'true') {
    return sessionStorage.getItem(PANELIST_UID_KEY);
  }
  return null;
}

export function clearPanelistSession(): void {
  sessionStorage.removeItem(PANELIST_SESSION_KEY);
  sessionStorage.removeItem(PANELIST_UID_KEY);
  sessionStorage.removeItem(PANELIST_FLOW_KEY);
}

export function generateVendorLink(surveyId: string, vendorId: string, pid?: string): string {
  const cleanPid = (pid || '').trim();
  const pidQuery = cleanPid ? `&pid=${encodeURIComponent(cleanPid)}` : '';
  return `${window.location.origin}/survey/${surveyId}/precheck?vendor=${vendorId}${pidQuery}&uid=`;
}

export function generatePanelistLink(surveyId: string, panelistId: string, pid?: string): string {
  const cleanPid = (pid || '').trim();
  const pidQuery = cleanPid && cleanPid !== surveyId ? `&pid=${encodeURIComponent(cleanPid)}` : '';
  return `${window.location.origin}/survey/${surveyId}/precheck?panelist=${panelistId}${pidQuery}&uid=`;
}
