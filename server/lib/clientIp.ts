import type { Request } from 'express';

const LOOPBACK_IPS = new Set(['::1', '127.0.0.1', '0.0.0.0', '::ffff:127.0.0.1']);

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
 * Extracts the real client IP address across direct connections and reverse proxies
 * (Vercel, Render, Cloudflare, Nginx) and strips IPv6-mapped IPv4 prefixes (::ffff:).
 */
export function getClientIp(req: Request): string {
  const rawCandidates: string[] = [];

  pushHeaderCandidates(rawCandidates, req.headers['cf-connecting-ip']);
  pushHeaderCandidates(rawCandidates, req.headers['true-client-ip']);
  pushHeaderCandidates(rawCandidates, req.headers['x-vercel-forwarded-for']);
  pushHeaderCandidates(rawCandidates, req.headers['x-real-ip']);
  pushHeaderCandidates(rawCandidates, req.headers['x-forwarded-for']);
  if (req.ip) rawCandidates.push(req.ip);
  if (req.socket?.remoteAddress) rawCandidates.push(req.socket.remoteAddress);

  const normalized = rawCandidates
    .map((ip) => ip.replace(/^::ffff:/i, '').trim())
    .filter(Boolean);

  const publicOrRoutable = normalized.find((ip) => !LOOPBACK_IPS.has(ip));
  if (publicOrRoutable) return publicOrRoutable;

  if (normalized[0] === '::1') return '127.0.0.1';
  return normalized[0] || 'Unknown';
}
