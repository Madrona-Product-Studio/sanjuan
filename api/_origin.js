/**
 * Exact-match origin check for San Juan's API routes.
 *
 * Replaces createOriginChecker from the vendored @madrona/api-utils, whose
 * `origin.startsWith(allowed)` test let lookalike hosts through
 * (https://www.sjiboating.com.attacker.example passed) and whose preview switch
 * admitted any *.vercel.app site. The canonical package in madrona-studio
 * should get the same fix; until then this module is used and the vendored
 * copy is left untouched.
 *
 * The Origin header is the signal. When a browser leaves it out (an <img src>
 * GET), the Referer is reduced to its origin and checked the same way. A
 * request with neither header:
 *   - POST and other non-GET methods: always refused.
 *   - GET: allowed by default (same-origin navigations, health probes), refused
 *     when the route passes `requireOrigin: true` (routes that spend money).
 *
 * A script can forge these headers. This keeps other websites from using the
 * API from a visitor's browser; the rate limits, and the Google key's own
 * quota, are what stop a determined caller.
 */

export const PRODUCTION_ORIGINS = [
  'https://sjiboating.com',
  'https://www.sjiboating.com',
  'https://sanjuan.vercel.app',
];

// Preview deployments of this project only: sanjuan-<hash or git-branch>-<team scope>.vercel.app
export const PREVIEW_ORIGIN_RE = /^https:\/\/sanjuan-[a-z0-9-]+-charliekoch-gmailcoms-projects\.vercel\.app$/;

export const LOCALHOST_ORIGINS = [
  'http://localhost:5173',
  'http://localhost:3000',
  'http://localhost:8080',
];

function isDevEnv(env = process.env) {
  return env.NODE_ENV !== 'production' && env.VERCEL_ENV !== 'production';
}

/** Reduce a header value to a bare origin (scheme://host[:port]) or null. */
export function toOrigin(value) {
  if (!value || typeof value !== 'string' || value === 'null') return null;
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return u.origin;
  } catch {
    return null;
  }
}

/**
 * True when `origin` (already reduced with toOrigin) is on the allow-list.
 * Pure: pass `env` in tests.
 */
export function isAllowedOrigin(origin, {
  allowedOrigins = PRODUCTION_ORIGINS,
  previewPattern = PREVIEW_ORIGIN_RE,
  localhostOrigins = LOCALHOST_ORIGINS,
  env = process.env,
} = {}) {
  if (!origin) return false;
  if (allowedOrigins.includes(origin)) return true;
  if (previewPattern && previewPattern.test(origin)) return true;
  if (isDevEnv(env) && localhostOrigins.includes(origin)) return true;
  return false;
}

/** The origin a request claims: Origin header first, else the Referer's origin. */
export function requestOrigin(req) {
  const h = req.headers || {};
  if (h.origin) return toOrigin(h.origin);
  return toOrigin(h.referer || h.referrer);
}

/**
 * Build a `checkOrigin(req, res)` gate. Returns true when allowed (and sets
 * Access-Control-Allow-Origin for a present, allowed origin); otherwise writes
 * 403 and returns false.
 */
export function createStrictOriginChecker({ requireOrigin = false, ...matchOpts } = {}) {
  return function checkOrigin(req, res) {
    const h = req.headers || {};
    const hasHeader = Boolean(h.origin || h.referer || h.referrer);

    if (!hasHeader) {
      if (req.method === 'GET' && !requireOrigin) return true;
      res.status(403).json({ error: 'Forbidden' });
      return false;
    }

    const origin = requestOrigin(req);
    if (!isAllowedOrigin(origin, matchOpts)) {
      res.status(403).json({ error: 'Forbidden' });
      return false;
    }

    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    return true;
  };
}
