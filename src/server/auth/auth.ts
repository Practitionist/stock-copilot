import 'server-only';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import { betterAuth, type BetterAuthPlugin } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { nextCookies } from 'better-auth/next-js';
import { admin, twoFactor } from 'better-auth/plugins';
import { createAccessControl } from 'better-auth/plugins/access';
import { BRAND } from '@/lib/brand';
import { siteUrls } from '@/lib/site-url';
import { db } from '@/server/db';
import { emailEnabled, sendEmail } from '@/server/email';
import { env } from '@/server/env';
import { IP_HEADERS, clientIp, networkOf } from '@/server/lib/client-ip';
import { AppError } from '@/server/lib/errors';
import { log } from '@/server/lib/log';
import { consumeAuthLimit, rateLimit } from '@/server/lib/rate-limit';
import { recordConsents } from '@/server/privacy/consent';
import { NAME_MAX, NAME_TOO_LONG, PASSWORD_COMMON, isCommonPassword, isSecondFactorPath, maySignInVia, parseRole, signupConsents } from './rules';

const DAY = 86_400;
const googleConfigured = () => Boolean(env().GOOGLE_CLIENT_ID && env().GOOGLE_CLIENT_SECRET);

/** What the sign-in screens may offer. */
export const authCapabilities = () => ({ google: googleConfigured(), email: emailEnabled() });

/** Roles exist, but none can use the plugin's HTTP endpoints: staff actions go through /api/admin, which audits them. */
const access = createAccessControl({ user: [], session: [] } as const);
const powerless = access.newRole({ user: [], session: [] });

/**
 * The plugin's lockout needs two columns (failedVerificationCount, lockedUntil) our table does not have.
 * The per-account limit in `beforeHook` does that job, so those fields are left out of the model.
 */
function twoFactorPlugin() {
  const plugin = twoFactor({ issuer: BRAND.name, trustDeviceMaxAge: 7 * DAY, accountLockout: { enabled: false } });
  const fields: Record<string, unknown> = plugin.schema.twoFactor.fields;
  delete fields.failedVerificationCount;
  delete fields.lockedUntil;
  return plugin;
}

/** Set by the HTTP handler, which starts these checks while the library makes its own. The hook below waits for them. */
export const startedLimits = new AsyncLocalStorage<Promise<void>>();
const LIMITED = ['/sign-in/email', '/sign-up/email'];
export async function accountLimits(path: string, body: unknown, headers: Headers): Promise<void> {
  const email = (body as { email?: unknown } | null | undefined)?.email;
  if (!LIMITED.includes(path) || typeof email !== 'string') return;
  // Per account, so guessing from many addresses is slowed too.
  if (path === '/sign-in/email') return limit(`signin:${emailKey(email)}`, 20, 900);
  // While email is off, sign-up has to say that an address is taken, or the person would be stuck. These two make it
  // useless for checking a list of addresses. The library's own limit, three in ten seconds, applies as well.
  await Promise.all([limit(`signup:${emailKey(email)}`, SIGNUPS_PER_EMAIL, 3600), limit(`signup-net:${networkOf(clientIp(headers))}`, SIGNUPS_PER_NETWORK, 3600)]);
}

/** The email itself is not stored. */
const emailKey = (email: string) => createHash('sha256').update(email.trim().toLowerCase()).digest('hex').slice(0, 32);
export const SIGNUPS_PER_EMAIL = 5;
export const SIGNUPS_PER_NETWORK = 40;

async function limit(key: string, max: number, windowSec: number) {
  try { await rateLimit(key, { max, windowSec }); } catch (error) {
    if (error instanceof AppError && error.code === 'RATE_LIMITED') throw new APIError('TOO_MANY_REQUESTS', { code: 'RATE_LIMITED', message: error.message.replace('requests', 'attempts') });
    throw error;
  }
}

const beforeHook = createAuthMiddleware(async (ctx) => {
  if ((ctx.path === '/sign-up/email' || ctx.path === '/update-user') && typeof ctx.body?.name === 'string' && ctx.body.name.trim().length > NAME_MAX) {
    throw new APIError('BAD_REQUEST', { code: 'NAME_TOO_LONG', message: NAME_TOO_LONG(ctx.body.name.trim().length) });
  }
  const chosen = ctx.path === '/sign-up/email' ? ctx.body?.password : ctx.path === '/reset-password' || ctx.path === '/change-password' ? ctx.body?.newPassword : null;
  if (typeof chosen === 'string' && isCommonPassword(chosen, typeof ctx.body?.email === 'string' ? ctx.body.email : '')) throw new APIError('BAD_REQUEST', { code: 'PASSWORD_COMMON', message: PASSWORD_COMMON });
  if (LIMITED.includes(ctx.path ?? '')) await (startedLimits.getStore() ?? accountLimits(ctx.path!, ctx.body, ctx.headers ?? new Headers()));
  if (ctx.path === '/two-factor/verify-totp' || ctx.path === '/two-factor/verify-backup-code') {
    const challenge = await ctx.getSignedCookie(ctx.context.createAuthCookie('two_factor').name, ctx.context.secret);
    const pending = challenge ? await ctx.context.internalAdapter.findVerificationValue(challenge) : null;
    if (pending) await limit(`2fa:${pending.value}`, 10, 900);
  }
  // A changed password always ends every other session, whatever the client asked for.
  if (ctx.path === '/change-password') return { context: { body: { ...ctx.body, revokeOtherSessions: true } } };
});

/**
 * Looking up a session that has ended normally tells the browser to forget its cookie. When a password change or a
 * sign-in has just replaced that cookie, an answer still on its way with the old one would delete the new one, and the
 * person was signed out by their own change. An ended session opens nothing, so its cookie can simply stay.
 */
function keepNewerCookie(): BetterAuthPlugin {
  return { id: 'keep-newer-cookie', hooks: { after: [{
    matcher: (ctx) => ctx.path === '/get-session',
    handler: createAuthMiddleware(async (ctx) => { if (!ctx.context.returned) ctx.context.responseHeaders?.delete('set-cookie'); }),
  }] } };
}

const savingConsents = new WeakMap<object, Promise<void>>();
const saveSignupConsents = (userId: string, body: { consents?: unknown } | undefined) =>
  recordConsents(db, userId, signupConsents(body?.consents)).catch(() => log.warn('auth.signup_consent_not_saved')); // onboarding asks again

function createAuth() {
  const e = env();
  const email = emailEnabled();
  return betterAuth({
    appName: BRAND.name,
    baseURL: e.NEXT_PUBLIC_APP_URL,
    trustedOrigins: siteUrls(),
    basePath: '/api/auth',
    secret: e.BETTER_AUTH_SECRET,
    database: prismaAdapter(db, { provider: 'postgresql' }),
    telemetry: { enabled: false },
    // Messages only: the extra arguments can hold request data.
    logger: { level: 'error', log: (_level, message) => log.error('auth.library', { message: message.slice(0, 120) }) },
    emailAndPassword: {
      enabled: true, minPasswordLength: 10, maxPasswordLength: 128,
      requireEmailVerification: email, revokeSessionsOnPasswordReset: true,
      // With email on, the reply is the same whether or not the address is taken. Only its owner is told, by email.
      ...(email ? { onExistingUserSignUp: async ({ user }: { user: { email: string } }) => {
        await sendEmail({ to: user.email, subject: 'You already have an account', paragraphs: ['Someone tried to create an account with this address, but you already have one. If it was you, sign in, or reset your password from the sign-in page.', 'If this was not you, you can ignore this email. Nothing has changed.'], action: { label: 'Sign in', url: `${e.NEXT_PUBLIC_APP_URL}/login` } });
      } } : {}),
      ...(email ? { sendResetPassword: async ({ user, url }: { user: { email: string }; url: string }) => {
        await sendEmail({ to: user.email, subject: 'Reset your password', paragraphs: ['Someone asked to reset the password for this account. The link works for one hour.', 'If this was not you, you can ignore this email.'], action: { label: 'Choose a new password', url } });
      } } : {}),
    },
    // Verification does not sign people in: that would skip the second factor.
    ...(email ? { emailVerification: { sendOnSignUp: true, sendOnSignIn: true, sendVerificationEmail: async ({ user, url }: { user: { email: string }; url: string }) => {
      await sendEmail({ to: user.email, subject: 'Confirm your email address', paragraphs: ['Confirm this address to finish creating your account.'], action: { label: 'Confirm email', url } });
    } } } : {}),
    socialProviders: googleConfigured() ? { google: { clientId: e.GOOGLE_CLIENT_ID!, clientSecret: e.GOOGLE_CLIENT_SECRET! } } : {},
    account: { encryptOAuthTokens: true },
    // Stated outright because Better Auth quietly skips these checks when NODE_ENV is "test".
    // `joins` reads a session with its user, and a user with their sign-in methods, in one query instead of two.
    advanced: { disableOriginCheck: false, disableCSRFCheck: false, database: { joins: true }, ipAddress: { ipAddressHeaders: IP_HEADERS } },
    // Every request reads the session row, so a revoked session or changed role applies at once.
    session: { expiresIn: 7 * DAY, updateAge: DAY, cookieCache: { enabled: false } },
    rateLimit: { enabled: true, window: 60, max: 100, customStorage: { consume: consumeAuthLimit } },
    user: {
      additionalFields: {
        onboardingCompleted: { type: 'boolean', required: false, defaultValue: false, input: false },
      },
    },
    databaseHooks: {
      user: { create: {
        before: async (user) => ({ data: { ...user, role: 'investor', twoFactorEnabled: false } }),
        // The boxes ticked on the form are saved with the account, so nothing is lost if the next page never opens.
        after: async (user, ctx) => { if (ctx?.path === '/sign-up/email') await (savingConsents.get(ctx) ?? saveSignupConsents(user.id, ctx.body)); },
      } },
      session: { create: { before: async (session, ctx) => {
        // The account exists by now, so what was agreed to is saved while the session is. The hook above waits for it.
        if (ctx?.path === '/sign-up/email') savingConsents.set(ctx, saveSignupConsents(session.userId, ctx.body));
        if (isSecondFactorPath(ctx?.path)) return; // allowed for everyone, so there is nothing to look up
        const user = await db.user.findUnique({ where: { id: session.userId }, select: { role: true, twoFactorEnabled: true } });
        if (user && !maySignInVia(ctx?.path, { role: parseRole(user.role), twoFactorEnabled: user.twoFactorEnabled })) {
          throw new APIError('FORBIDDEN', { code: 'PASSWORD_AND_CODE_REQUIRED', message: 'This account signs in with a password and an authenticator code.' });
        }
      } } },
    },
    hooks: { before: beforeHook },
    plugins: [
      twoFactorPlugin(),
      admin({ defaultRole: 'investor', adminRoles: [], ac: access, roles: { investor: powerless, business_admin: powerless, staff_engineer: powerless }, bannedUserMessage: 'This account is closed or being deleted, so nobody can sign in to it.' }),
      keepNewerCookie(),
      nextCookies(),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
let instance: Auth | undefined;
export const getAuth = (): Auth => (instance ??= createAuth());
