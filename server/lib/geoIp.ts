import type { Request } from 'express';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const geoipCountry = require('geoip-country') as {
  lookup: (ip: string) => { country?: string; name?: string } | null;
};

/**
 * Resolves the 2-letter ISO country code for a request IP using offline GeoIP first,
 * falling back to CDN proxy headers (Cloudflare / Vercel) when available.
 */
export function resolveCountryCode(req: Request, clientIp: string): string {
  const cleanIp = String(clientIp || '').replace(/^::ffff:/i, '').trim();
  if (cleanIp && cleanIp !== '127.0.0.1' && cleanIp !== '::1' && cleanIp !== '0.0.0.0') {
    const match = geoipCountry.lookup(cleanIp);
    if (match?.country) {
      return String(match.country).trim().toUpperCase();
    }
  }

  const headerCountry =
    req.headers['cf-ipcountry'] ||
    req.headers['x-vercel-ip-country'] ||
    req.headers['x-country-code'];
  if (typeof headerCountry === 'string') {
    const code = headerCountry.trim().toUpperCase();
    if (code && code !== 'XX' && code !== 'T1') {
      return code;
    }
  }

  return '';
}

export function normalizeCountryCodes(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  for (const item of input) {
    const code = String(item || '').trim().toUpperCase();
    if (/^[A-Z]{2}$/.test(code)) {
      seen.add(code);
    }
  }
  return Array.from(seen);
}

export function normalizeCountryLinks(input: unknown): Array<{ countryCode: string; link: string }> {
  if (!Array.isArray(input)) return [];
  const map = new Map<string, string>();
  for (const row of input) {
    if (!row || typeof row !== 'object') continue;
    const code = String((row as any).countryCode || '').trim().toUpperCase();
    const rawLink = String((row as any).link || '')
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .trim();
    if (/^[A-Z]{2}$/.test(code) && rawLink) {
      map.set(code, rawLink);
    }
  }
  return Array.from(map.entries()).map(([countryCode, link]) => ({ countryCode, link }));
}
