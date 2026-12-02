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

export function generateVendorLink(surveyId: string, vendorId: string, pid?: string): string {
  const cleanPid = (pid || '').trim();
  const pidQuery = cleanPid ? `&pid=${encodeURIComponent(cleanPid)}` : '';
  return `${window.location.origin}/survey/${surveyId}/precheck?vendor=${vendorId}${pidQuery}&uid=`;
}
