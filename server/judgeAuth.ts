import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export const JUDGE_TOKEN_PREFIX = 'pause-judge.';
export const JUDGE_UID = 'judge-test-login';

const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
const FALLBACK_SESSION_SECRET = randomBytes(32).toString('hex');

// Precomputed scrypt salt & hash for the optional default hackathon judge account
// (can be overridden anytime with TEST_LOGIN_USERNAME / TEST_LOGIN_PASSWORD env vars).
const DEFAULT_JUDGE_USERNAME = 'test_login';
const DEFAULT_PASSWORD_SALT = 'pause_judge_v1_salt';
const DEFAULT_PASSWORD_HASH = scryptSync('Hackathon2026', DEFAULT_PASSWORD_SALT, 64);

function getSessionSecret(): string {
  const envSecret = process.env.SESSION_SECRET?.trim();
  return envSecret && envSecret.length >= 16 ? envSecret : FALLBACK_SESSION_SECRET;
}

function safeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export function verifyJudgeCredentials(username: string, password: string): boolean {
  if (typeof username !== 'string' || typeof password !== 'string') return false;
  const cleanUser = username.trim();
  if (!cleanUser || !password) return false;

  const expectedUser = process.env.TEST_LOGIN_USERNAME?.trim() || DEFAULT_JUDGE_USERNAME;
  const userMatches = safeEqualStrings(cleanUser, expectedUser);

  const envPassword = process.env.TEST_LOGIN_PASSWORD;
  let passwordMatches = false;
  if (typeof envPassword === 'string' && envPassword.length > 0) {
    const expectedHash = scryptSync(envPassword, DEFAULT_PASSWORD_SALT, 64);
    const actualHash = scryptSync(password, DEFAULT_PASSWORD_SALT, 64);
    passwordMatches = timingSafeEqual(actualHash, expectedHash);
  } else {
    const actualHash = scryptSync(password, DEFAULT_PASSWORD_SALT, 64);
    passwordMatches = timingSafeEqual(actualHash, DEFAULT_PASSWORD_HASH);
  }

  return userMatches && passwordMatches;
}

function signPayload(payloadB64: string): string {
  return createHmac('sha256', getSessionSecret()).update(payloadB64).digest('base64url');
}

export function issueJudgeToken(): { token: string; expiresAt: number; uid: string; username: string } {
  const expiresAt = Date.now() + TOKEN_TTL_MS;
  const username = process.env.TEST_LOGIN_USERNAME?.trim() || DEFAULT_JUDGE_USERNAME;
  const payload = JSON.stringify({ sub: JUDGE_UID, exp: expiresAt, iat: Date.now(), role: 'judge' });
  const payloadB64 = Buffer.from(payload, 'utf8').toString('base64url');
  const sig = signPayload(payloadB64);
  return {
    token: `${JUDGE_TOKEN_PREFIX}${payloadB64}.${sig}`,
    expiresAt,
    uid: JUDGE_UID,
    username,
  };
}

export function verifyJudgeToken(token: string): string | null {
  if (!token.startsWith(JUDGE_TOKEN_PREFIX)) return null;
  const rest = token.slice(JUDGE_TOKEN_PREFIX.length);
  const dot = rest.indexOf('.');
  if (dot <= 0) return null;
  const payloadB64 = rest.slice(0, dot);
  const sig = rest.slice(dot + 1);
  if (!payloadB64 || !sig) return null;

  const expectedSig = signPayload(payloadB64);
  if (!safeEqualStrings(sig, expectedSig)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      sub?: unknown;
      exp?: unknown;
      role?: unknown;
    };
    if (parsed.sub !== JUDGE_UID || parsed.role !== 'judge') return null;
    if (typeof parsed.exp !== 'number' || Date.now() >= parsed.exp) return null;
    return JUDGE_UID;
  } catch {
    return null;
  }
}
