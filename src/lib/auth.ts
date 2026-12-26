import { cookies } from 'next/headers';
import { prisma } from './db';
import bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'crypto';
import type { User } from '@prisma/client';

const SESSION_COOKIE_NAME = 'session_token';
const SESSION_DURATION_DAYS = 30;

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

export async function verifyPassword(password: string, hashedPassword: string): Promise<boolean> {
  return bcrypt.compare(password, hashedPassword);
}

export async function createSession(userId: string): Promise<string> {
  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + SESSION_DURATION_DAYS);

  const session = await prisma.session.create({
    data: {
      userId,
      expiresAt,
    },
  });

  return session.id;
}

export async function setSessionCookie(sessionId: string) {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, sessionId, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    expires: new Date(Date.now() + SESSION_DURATION_DAYS * 24 * 60 * 60 * 1000),
    path: '/',
  });
}

export async function getSessionFromCookie() {
  const cookieStore = await cookies();
  const sessionId = cookieStore.get(SESSION_COOKIE_NAME)?.value;

  if (!sessionId) {
    return null;
  }

  const session = await prisma.session.findUnique({
    where: { id: sessionId },
    include: { user: true },
  });

  if (!session || session.expiresAt < new Date()) {
    if (session) {
      await prisma.session.delete({ where: { id: sessionId } });
    }
    return null;
  }

  return session;
}

export async function getCurrentUser() {
  const session = await getSessionFromCookie();
  return session?.user ?? null;
}

const API_TOKEN_PREFIX = 'rt_';

export type RecordSource = 'web' | 'claude';

/** The authenticated user plus how they authenticated: cookie → 'web', API token → 'claude'. */
export interface Actor {
  user: User;
  source: RecordSource;
}

export function hashApiToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Returns the plaintext token (shown once) and the hash to store. */
export function generateApiToken(): { token: string; tokenHash: string } {
  const token = API_TOKEN_PREFIX + randomBytes(32).toString('base64url');
  return { token, tokenHash: hashApiToken(token) };
}

/**
 * Authenticate an API request by `Authorization: Bearer rt_...` or, when no
 * Authorization header is sent, by the session cookie. A request that sends an
 * Authorization header never falls back to the cookie: an invalid or revoked
 * token is rejected.
 */
export async function getActor(request: Request): Promise<Actor | null> {
  const header = request.headers.get('authorization');
  if (header === null) {
    const user = await getCurrentUser();
    return user ? { user, source: 'web' } : null;
  }

  const match = header.match(/^Bearer\s+(rt_\S+)$/);
  if (!match) return null;

  const apiToken = await prisma.apiToken.findUnique({
    where: { tokenHash: hashApiToken(match[1]) },
    include: { user: true },
  });
  if (!apiToken || apiToken.revokedAt) return null;

  await prisma.apiToken.update({
    where: { id: apiToken.id },
    data: { lastUsedAt: new Date() },
  });

  return { user: apiToken.user, source: 'claude' };
}

/**
 * For cookie-only routes (e.g. token management): rejects any request that
 * carries an Authorization header, so a token can't manage tokens.
 */
export async function getCookieUser(request: Request) {
  if (request.headers.get('authorization') !== null) return null;
  return getCurrentUser();
}

export async function requireAuth() {
  const user = await getCurrentUser();
  if (!user) {
    return null;
  }
  return user;
}

export async function logout() {
  const cookieStore = await cookies();
  const sessionId = cookieStore.get(SESSION_COOKIE_NAME)?.value;

  if (sessionId) {
    await prisma.session.delete({ where: { id: sessionId } }).catch(() => {});
    cookieStore.delete(SESSION_COOKIE_NAME);
  }
}

export async function deleteSessionCookie() {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE_NAME);
}
