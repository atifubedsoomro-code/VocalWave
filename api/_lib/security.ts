export interface ServerlessReqLike {
  method?: string;
  body?: unknown;
  headers?: Record<string, string | string[] | undefined>;
  socket?: { remoteAddress?: string };
}

export interface ServerlessResLike {
  status: (code: number) => ServerlessResLike;
  setHeader: (name: string, value: string) => void;
  json: (data: unknown) => void;
  send: (body: Buffer | string) => void;
}

export interface GuardOptions {
  maxBodyBytes?: number;
  limitPerMinute?: number;
  limitPerHour?: number;
  bucket?: string;
}

interface IpBucket {
  timestamps: number[];
}

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const MAX_TRACKED_IPS = 2000;
const ipBuckets = new Map<string, IpBucket>();

function getHeader(
  headers: Record<string, string | string[] | undefined> | undefined,
  key: string
): string {
  if (!headers) return '';
  const direct = headers[key] ?? headers[key.toLowerCase()];
  if (Array.isArray(direct)) return direct[0] || '';
  return typeof direct === 'string' ? direct : '';
}

export function getClientIp(req: ServerlessReqLike): string {
  const forwarded = getHeader(req.headers, 'x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = getHeader(req.headers, 'x-real-ip').trim();
  if (realIp) return realIp;
  return req.socket?.remoteAddress || 'unknown';
}

function getAllowedOriginsFromEnv(): string[] {
  const raw = process.env.ALLOWED_ORIGINS || '';
  return raw
    .split(',')
    .map((item) => item.trim().toLowerCase().replace(/\/+$/, ''))
    .filter(Boolean);
}

function isOriginAllowed(originOrReferer: string, hostHeader: string): boolean {
  if (!originOrReferer) {
    // Allow direct server-to-server or same-origin callers that omit Origin/Referer
    return true;
  }
  let parsed: URL;
  try {
    parsed = new URL(originOrReferer);
  } catch {
    return false;
  }

  const originLower = parsed.origin.toLowerCase();
  const hostname = parsed.hostname.toLowerCase();
  const reqHost = hostHeader.toLowerCase().split(':')[0];

  if (reqHost && hostname === reqHost) return true;
  if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1') return true;
  if (hostname.endsWith('.vercel.app') || hostname.endsWith('.run.app')) return true;

  const envAllowed = getAllowedOriginsFromEnv();
  for (const allowed of envAllowed) {
    if (originLower === allowed || hostname === allowed) return true;
  }
  return false;
}

export function parseJsonBody(rawBody: unknown): Record<string, unknown> {
  if (!rawBody) return {};
  if (typeof rawBody === 'string') {
    try {
      const parsed = JSON.parse(rawBody);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  return typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : {};
}

function estimateBodyBytes(rawBody: unknown): number {
  if (!rawBody) return 0;
  if (typeof rawBody === 'string') return Buffer.byteLength(rawBody, 'utf8');
  if (Buffer.isBuffer(rawBody)) return rawBody.length;
  try {
    return Buffer.byteLength(JSON.stringify(rawBody), 'utf8');
  } catch {
    return 0;
  }
}

function pruneBuckets(now: number): void {
  if (ipBuckets.size <= MAX_TRACKED_IPS) return;
  for (const [key, bucket] of ipBuckets.entries()) {
    const active = bucket.timestamps.filter((t) => now - t < HOUR_MS);
    if (active.length === 0) {
      ipBuckets.delete(key);
    } else {
      bucket.timestamps = active;
    }
  }
}

/**
 * Guards AI/TTS API endpoints against cross-origin quota scraping, oversized payloads,
 * and burst floods. Returns true when the request is allowed, or writes the HTTP error
 * response (403 / 413 / 429) and returns false.
 */
export function enforceApiGuard(
  req: ServerlessReqLike,
  res: ServerlessResLike,
  options: GuardOptions = {}
): boolean {
  const maxBodyBytes = options.maxBodyBytes ?? 64 * 1024;
  const limitPerMinute = options.limitPerMinute ?? 20;
  const limitPerHour = options.limitPerHour ?? 120;
  const bucketName = options.bucket || 'default';

  const host = getHeader(req.headers, 'x-forwarded-host') || getHeader(req.headers, 'host');
  const origin = getHeader(req.headers, 'origin');
  const referer = getHeader(req.headers, 'referer');
  const sourceHeader = origin || referer;

  if (!isOriginAllowed(sourceHeader, host)) {
    res.setHeader('X-VocalWave-Reason', 'origin-blocked');
    res.status(403).json({ error: 'Cross-origin request blocked.' });
    return false;
  }

  const contentLength = Number(getHeader(req.headers, 'content-length') || '0');
  if ((Number.isFinite(contentLength) && contentLength > maxBodyBytes) || estimateBodyBytes(req.body) > maxBodyBytes) {
    res.setHeader('X-VocalWave-Reason', 'payload-too-large');
    res.status(413).json({ error: 'Request payload is too large.' });
    return false;
  }

  const now = Date.now();
  pruneBuckets(now);

  const ip = getClientIp(req);
  const key = `${bucketName}:${ip}`;
  const entry = ipBuckets.get(key) || { timestamps: [] };
  const recentHour = entry.timestamps.filter((t) => now - t < HOUR_MS);
  const recentMinute = recentHour.filter((t) => now - t < MINUTE_MS);

  if (recentMinute.length >= limitPerMinute) {
    const oldest = recentMinute[0] || now;
    const retryAfterSec = Math.max(1, Math.ceil((MINUTE_MS - (now - oldest)) / 1000));
    res.setHeader('Retry-After', String(retryAfterSec));
    res.setHeader('X-RateLimit-Remaining', '0');
    res.setHeader('X-VocalWave-Reason', 'rate-limit-minute');
    res.status(429).json({
      error: `Too many requests. Please wait ${retryAfterSec}s before trying again.`,
    });
    return false;
  }

  if (recentHour.length >= limitPerHour) {
    const oldest = recentHour[0] || now;
    const retryAfterSec = Math.max(1, Math.ceil((HOUR_MS - (now - oldest)) / 1000));
    res.setHeader('Retry-After', String(retryAfterSec));
    res.setHeader('X-RateLimit-Remaining', '0');
    res.setHeader('X-VocalWave-Reason', 'rate-limit-hour');
    res.status(429).json({
      error: 'Hourly generation quota reached. Please try again later.',
    });
    return false;
  }

  recentHour.push(now);
  entry.timestamps = recentHour;
  ipBuckets.set(key, entry);

  const remaining = Math.max(0, Math.min(limitPerMinute - recentMinute.length - 1, limitPerHour - recentHour.length));
  res.setHeader('X-RateLimit-Remaining', String(remaining));
  return true;
}

/**
 * Produces a short, safe diagnostic code for response headers without ever leaking secrets.
 */
export function sanitizeFailureReason(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || 'unknown-error');
  const lower = raw.toLowerCase();
  if (lower.includes('api_key_invalid') || lower.includes('api key not valid')) return 'api-key-invalid';
  if (lower.includes('permission_denied') || lower.includes('403')) return 'api-permission-denied';
  if (lower.includes('resource_exhausted') || lower.includes('429')) return 'api-quota-exhausted';
  if (lower.includes('timeout') || lower.includes('aborted')) return 'upstream-timeout';
  if (lower.includes('not_found') || lower.includes('404')) return 'model-not-found';
  if (lower.includes('fetch failed') || lower.includes('enotfound')) return 'network-unreachable';
  return 'primary-engine-error';
}
