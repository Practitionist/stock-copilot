import type { ConsentPurpose, Role } from '@/contracts';
import { roles } from '../../contracts/common.ts';

export const isStaff = (role: Role) => role !== 'investor';
export const parseRole = (value: unknown): Role => (roles as readonly unknown[]).includes(value) ? (value as Role) : 'investor';

/** Staff powers exist only while two-factor is on. Until then the account acts as an investor everywhere. */
export const effectiveRole = (role: Role, twoFactorEnabled: boolean): Role => (isStaff(role) && !twoFactorEnabled ? 'investor' : role);

export const homeFor = (role: Role) => ({ investor: '/ask', business_admin: '/admin', staff_engineer: '/admin/system' })[role];

/** Paths where a second factor has been, or is about to be, checked. */
const TWO_FACTOR_SAFE = ['/sign-in/email', '/sign-up/email', '/change-password'];
/**
 * Better Auth asks for the second factor only after a password sign-in. Any other route to a session
 * (Google, for example) would skip it, so staff and two-factor accounts may not use one.
 */
export const maySignInVia = (path: string | undefined, account: { role: Role; twoFactorEnabled: boolean }): boolean => (!isStaff(account.role) && !account.twoFactorEnabled) || isSecondFactorPath(path);
export const isSecondFactorPath = (path: string | undefined): boolean => path !== undefined && (TWO_FACTOR_SAFE.includes(path) || path.startsWith('/two-factor/'));

export const PASSWORD_COMMON = 'Too many people use this password, so it is easily guessed. Choose another, for example three words that do not belong together.';
/** What the most used passwords are made of. Digits and signs around them, or a zero for an "o", do not make them harder to guess. */
const USED_MOST = new Set('password passwort passcode pass word welcome admin administrator login letmein iloveyou ilove loveyou qwerty qwertyuiop qwert asdfgh asdfghjkl zxcvbnm zxcvbn abc abcd abcde abcdef abcdefgh abcdefghij changeme secret monkey dragon master sunshine princess football cricket india bharat indian krishna ganesh shiva jaishreeram omsairam sairam test testing user guest default hello hellohello mypassword passwordpassword qwertyqwerty stock stocks investor invest money'.split(' '));
const PLAIN: Record<string, string> = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's', '!': 'i' };
const inARow = (digits: string) => { const steps = new Set([...digits].slice(1).map((d, i) => (Number(d) - Number(digits[i]) + 10) % 10)); return steps.size === 1; };
/** One of the passwords that are tried first. `email`: its own address is no secret either. */
export function isCommonPassword(password: string, email = ''): boolean {
  const low = password.toLowerCase(), letters = low.replace(/[^a-z]/g, ''), read = low.replace(/^[^a-z]+|[^a-z]+$/g, '').replace(/[013457@$!]/g, (c) => PLAIN[c]!).replace(/[^a-z]/g, '');
  const name = email.toLowerCase().split('@')[0]!;
  return new Set(low).size <= 2 || (/^\d+$/.test(low) && (inARow(low) || inARow(low.slice(0, 9)))) || USED_MOST.has(letters) || USED_MOST.has(read)
    || /^(?:1q2w3e4r|1qaz2wsx|q1w2e3r4|zaq12wsx|qazwsx)/.test(low) || /^(\w{2,6})\1+$/.test(low) || (name.length >= 5 && low.replace(/[^a-z0-9]/g, '').replace(/\d+$/, '') === name.replace(/[^a-z0-9]/g, '').replace(/\d+$/, '')) || low === email.toLowerCase();
}

export const NAME_MAX = 80;
export const NAME_TOO_LONG = (length: number) => `Names can have up to ${NAME_MAX} characters. This one has ${length}.`;

/** What the sign-up form says was agreed to. Only a ticked box counts, and AI use needs the terms as well. */
export function signupConsents(sent: unknown): { purpose: ConsentPurpose; granted: true }[] {
  const { terms, ai } = (typeof sent === 'object' && sent !== null ? sent : {}) as { terms?: unknown; ai?: unknown };
  if (terms !== true) return [];
  return [{ purpose: 'ACCOUNT', granted: true }, { purpose: 'RESEARCH_TERMS', granted: true }, ...(ai === true ? [{ purpose: 'AI_PROCESSING', granted: true } as const] : [])];
}

/** Better Auth routes that only work when email can be delivered. */
export const isEmailPath = (path: string) => /^\/(request-password-reset|reset-password|send-verification-email|verify-email)(\/|$)/.test(path);
