import type { Request } from 'express';

const LOOPBACK_IPS = new Set(['::1', '127.0.0.1', '0.0.0.0', '::ffff:127.0.0.1']);

function isNonPublicIp(ip: string): boolean {
  if (!ip || LOOPBACK_IPS.has(ip)) return true;
  if (/^10\./.test(ip) || /^192\.168\./.test(ip) || /^169\.254\./.test(ip)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return true;
  if (/^(fc|fd|fe80:)/i.test(ip)) return true;
  return false;
}

function pushHeaderCandidates(target: string[], val: string | string[] | undefined): void {
  if (!val) return;
  if (Array.isArray(val)) {
    for (const item of val) pushHeaderCandidates(target, item);
    return;
  }
  for (const part of String(val).split(',')) {
    const cleaned = part.trim();
    if (cleaned) target.push(cleaned);
  }
}

/**
 * Extracts the real client IP address across Vercel -> Cloudflare/Render proxy chains.
 * Checks x-vercel-forwarded-for and x-forwarded-for before cf-connecting-ip / x-real-ip,
 * because upstream edge proxies (e.g. Cloudflare in front of Render) set cf-connecting-ip
 * to Vercel's rewrite server IP rather than the originating visitor IP.
 */
export function getClientIp(req: Request): string {
  const rawCandidates: string[] = [];

  pushHeaderCandidates(rawCandidates, req.headers['x-vercel-forwarded-for']);
  pushHeaderCandidates(rawCandidates, req.headers['x-forwarded-for']);
  pushHeaderCandidates(rawCandidates, req.headers['cf-connecting-ip']);
  pushHeaderCandidates(rawCandidates, req.headers['true-client-ip']);
  pushHeaderCandidates(rawCandidates, req.headers['x-real-ip']);
  if (req.ip) rawCandidates.push(req.ip);
  if (req.socket?.remoteAddress) rawCandidates.push(req.socket.remoteAddress);

  const normalized = rawCandidates
    .map((ip) => ip.replace(/^::ffff:/i, '').trim())
    .filter(Boolean);

  const publicIp = normalized.find((ip) => !isNonPublicIp(ip));
  if (publicIp) return publicIp;

  if (normalized[0] === '::1') return '127.0.0.1';
  return normalized[0] || 'Unknown';
}
