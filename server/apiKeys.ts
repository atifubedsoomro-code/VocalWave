import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function readFirebaseProjectId(): string {
  try {
    const raw = fs.readFileSync(path.resolve(__dirname, '../firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(raw) as { projectId?: string };
    if (parsed.projectId) return parsed.projectId;
  } catch {
    // ignore missing config
  }
  return process.env.GOOGLE_CLOUD_PROJECT || 'cosmic-glow-6x6pd';
}

const FIREBASE_PROJECT_ID = readFirebaseProjectId();
const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

// Server signing secret for VocalWave API keys (in-memory fallback per session when env unset)
const SIGNING_SECRET =
  process.env.VOCALWAVE_API_SIGNING_SECRET?.trim() || crypto.randomBytes(32).toString('hex');

interface CertCache {
  certs: Record<string, string>;
  expiresAt: number;
}

let certCache: CertCache | null = null;
const revokedKeyIds = new Set<string>();
const keyOwners = new Map<string, string>();

async function getGoogleCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (certCache && certCache.expiresAt > now) {
    return certCache.certs;
  }

  const res = await fetch(GOOGLE_CERTS_URL);
  if (!res.ok) {
    throw new Error('Failed to fetch Firebase public signing certificates.');
  }
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 3600 * 1000;
  const certs = (await res.json()) as Record<string, string>;

  certCache = {
    certs,
    expiresAt: now + maxAgeMs,
  };
  return certs;
}

function base64UrlToBuffer(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + '='.repeat(pad), 'base64');
}

export interface VerifiedFirebaseUser {
  uid: string;
  email?: string;
}

export async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseUser> {
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed authentication token.');
  }

  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(base64UrlToBuffer(headerB64).toString('utf8')) as {
    alg?: string;
    kid?: string;
  };
  const payload = JSON.parse(base64UrlToBuffer(payloadB64).toString('utf8')) as {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    email?: string;
  };

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported Firebase token header.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload.exp || payload.exp <= nowSec) {
    throw new Error('Session expired. Please sign in again.');
  }
  if (payload.aud !== FIREBASE_PROJECT_ID) {
    throw new Error('Token audience mismatch.');
  }
  if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) {
    throw new Error('Token issuer mismatch.');
  }
  if (!payload.sub || typeof payload.sub !== 'string') {
    throw new Error('Missing user subject in token.');
  }

  const certs = await getGoogleCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error('Unknown Firebase signing key.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();

  const signature = base64UrlToBuffer(sigB64);
  if (!verifier.verify(certPem, signature)) {
    throw new Error('Invalid Firebase token signature.');
  }

  return {
    uid: payload.sub,
    email: payload.email,
  };
}

export interface VocalWaveKeyPayload {
  kid: string;
  uid: string;
  name: string;
  iat: number;
}

function signKeyPayload(encodedPayload: string): string {
  return crypto
    .createHmac('sha256', SIGNING_SECRET)
    .update(encodedPayload)
    .digest('base64url');
}

export function mintDeveloperApiKey(uid: string, rawName: string): {
  id: string;
  ownerId: string;
  name: string;
  keyPrefix: string;
  keyHash: string;
  apiKey: string;
  createdAt: number;
  updatedAt: number;
} {
  const cleanName =
    rawName
      .trim()
      .replace(/\s+/g, ' ')
      .slice(0, 80) || 'Production Voiceover Key';
  const id = `vwk_${crypto.randomBytes(8).toString('hex')}`;
  const now = Date.now();

  const payload: VocalWaveKeyPayload = {
    kid: id,
    uid,
    name: cleanName,
    iat: now,
  };

  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = signKeyPayload(encodedPayload);
  const apiKey = `vw_live_${encodedPayload}.${signature}`;

  const keyHash = crypto.createHash('sha256').update(apiKey).digest('hex');
  const keyPrefix = `${apiKey.slice(0, 12)}...${apiKey.slice(-4)}`;
  keyOwners.set(id, uid);

  return {
    id,
    ownerId: uid,
    name: cleanName,
    keyPrefix,
    keyHash,
    apiKey,
    createdAt: now,
    updatedAt: now,
  };
}

export function revokeDeveloperApiKey(keyId: string, callerUid: string): boolean {
  if (!keyId) return false;
  const knownOwner = keyOwners.get(keyId);
  if (knownOwner && knownOwner !== callerUid) {
    return false;
  }
  revokedKeyIds.add(keyId);
  return true;
}

export function verifyDeveloperApiKey(token: string): VocalWaveKeyPayload | null {
  if (!token || !token.startsWith('vw_live_')) {
    return null;
  }

  const body = token.slice('vw_live_'.length);
  const dotIdx = body.lastIndexOf('.');
  if (dotIdx <= 0) return null;

  const encodedPayload = body.slice(0, dotIdx);
  const providedSig = body.slice(dotIdx + 1);
  const expectedSig = signKeyPayload(encodedPayload);

  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      base64UrlToBuffer(encodedPayload).toString('utf8')
    ) as VocalWaveKeyPayload;
    if (!parsed.kid || !parsed.uid || revokedKeyIds.has(parsed.kid)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
