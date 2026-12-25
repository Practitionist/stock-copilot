import 'server-only';
import { cache } from 'react';
import type { Role, SessionUser } from '@/contracts';
import { withoutDatabase } from '@/lib/database-url';
import { AppError } from '@/server/lib/errors';
import { log } from '@/server/lib/log';
import { getAuth } from './auth';
import { isDemoAccount } from './demo';
import { effectiveRole, homeFor, isStaff, parseRole } from './rules';

export interface Identity { user: SessionUser; assignedRole: Role; needsTwoFactor: boolean; sessionCreatedAt: Date }

/** The session plus the role the account was given, which differs from `user.role` until staff turn on two-factor. */
export async function getIdentity(headers: Headers): Promise<Identity | null> {
  if (withoutDatabase() || !headers.get('cookie')) return null;
  const found = await getAuth().api.getSession({ headers }).catch((error: unknown) => {
    log.error('auth.session_lookup_failed', { message: error instanceof Error ? error.name : 'unknown' });
    throw new AppError('UNAVAILABLE', 'We could not check your sign-in just now. Please try again.');
  });
  if (!found) return null;
  const { user, session } = found;
  if (user.banned && !(user.banExpires && new Date(user.banExpires) < new Date())) return null;
  const assignedRole = parseRole(user.role);
  const twoFactorEnabled = Boolean(user.twoFactorEnabled), trusted = twoFactorEnabled || isDemoAccount(user.email);
  return {
    user: { id: user.id, name: user.name, email: user.email, role: effectiveRole(assignedRole, trusted), onboardingCompleted: Boolean(user.onboardingCompleted), twoFactorEnabled },
    assignedRole, needsTwoFactor: isStaff(assignedRole) && !trusted, sessionCreatedAt: new Date(session.createdAt),
  };
}

/** `role` is 'investor' for staff who have not turned on two-factor, so no route can grant them staff access. */
export async function getSessionUser(headers: Headers): Promise<SessionUser | null> {
  return (await getIdentity(headers))?.user ?? null;
}

/**
 * For pages anyone may open. `unsure` means the person has a sign-in we could not check just now: the page still
 * opens, but it must not tell them they are signed out.
 */
export async function getVisitor(headers: Headers): Promise<{ user: SessionUser | null; unsure: boolean }> {
  try { return { user: await getSessionUser(headers), unsure: false }; } catch { return { user: null, unsure: true }; }
}

// Layouts and pages both ask; one lookup per request is enough.
const currentIdentity = cache(async () => {
  const { headers } = await import('next/headers');
  return getIdentity(await headers());
});

/** `getVisitor` for the page being drawn, with one lookup however many parts of it ask. */
export async function currentVisitor(): Promise<{ user: SessionUser | null; unsure: boolean }> {
  try { return { user: (await currentIdentity())?.user ?? null, unsure: false }; } catch { return { user: null, unsure: true }; }
}

/** Whether the person was given a staff role that does nothing until they turn on two-step sign-in. */
export const waitsForTwoFactor = async (): Promise<boolean> => (await currentIdentity())?.needsTwoFactor ?? false;

/** For pages and server actions: redirects to /login when signed out, to the role's home when the role is wrong. */
export async function requireUser(roles?: readonly Role[]): Promise<SessionUser> {
  // Loaded here because next/navigation cannot be imported by the node:test runner.
  const { redirect } = await import('next/navigation');
  const identity = await currentIdentity();
  if (!identity) return redirect('/login');
  const { user, assignedRole, needsTwoFactor } = identity;
  if (!roles || roles.includes(user.role)) return user;
  if (needsTwoFactor && roles.includes(assignedRole)) return redirect('/two-factor?setup=1');
  return redirect(homeFor(user.role));
}
