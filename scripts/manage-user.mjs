#!/usr/bin/env node
// Operator CLI for accounts. DATABASE_URL must point at the target database.
//
//   node --env-file=.env scripts/manage-user.mjs set-role <email> <investor|business_admin|staff_engineer>
//   node --env-file=.env scripts/manage-user.mjs lock <email>
//   node --env-file=.env scripts/manage-user.mjs reset-password <email>
//   node --env-file=.env scripts/manage-user.mjs reset-two-factor <email>
//   node --env-file=.env scripts/manage-user.mjs confirm-email <email>
//
// set-role          The person signs up at /signup first. Staff roles have no effect until they turn on two-factor.
// lock              Replaces the password with one nobody knows and signs the person out everywhere.
// reset-password    For when email is off. Prints a temporary password ONCE. Confirm who is asking first,
//                   and share it over a secure channel, never by plain email or chat.
// reset-two-factor  For someone who lost their authenticator and backup codes. Confirm who is asking first.
// confirm-email     For someone who cannot receive our confirmation email. Check that they own the address first.
//
// A database on another machine is refused unless ALLOW_REMOTE_USER_ADMIN=true is set for that one command.
// Every command ends all sessions at once and is written to the audit log.
import crypto from 'node:crypto';
import { hashPassword } from 'better-auth/crypto';
import pg from 'pg';
import { generateTemporaryPassword } from './lib/password.mjs';

const ROLES = ['investor', 'business_admin', 'staff_engineer'];
const COMMANDS = ['set-role', 'lock', 'reset-password', 'reset-two-factor', 'confirm-email'];
class UsageError extends Error {}

/** A stray DATABASE_URL in a shell must never change a real account by accident. */
function assertDatabaseAllowed(url) {
  let host;
  try { host = new URL(url).hostname; } catch { throw new UsageError('DATABASE_URL is not a valid address.'); }
  if (['localhost', '127.0.0.1', '[::1]', 'postgres'].includes(host) || process.env.ALLOW_REMOTE_USER_ADMIN === 'true') return;
  throw new UsageError('DATABASE_URL points at a remote database. Set ALLOW_REMOTE_USER_ADMIN=true for this one command to confirm.');
}

/** Changes nothing, and returns 0, for an account that only uses Google. */
async function setPassword(client, userId, hash) {
  const { rowCount } = await client.query(`UPDATE better_auth_accounts SET password = $2, updated_at = now() WHERE user_id = $1 AND provider_id = 'credential'`, [userId, hash]);
  return rowCount;
}

async function run(client, command, email, role) {
  const { rows: [user] } = await client.query('SELECT id FROM better_auth_users WHERE lower(email) = $1 FOR UPDATE', [email]);
  if (!user) throw new UsageError(`No user with email ${email}.`);
  let message;
  if (command === 'set-role') {
    await client.query('UPDATE better_auth_users SET role = $2, updated_at = now() WHERE id = $1', [user.id, role]);
    message = `${email} is now ${role}.${role === 'investor' ? '' : ' They must turn on two-factor before any staff page opens.'}`;
  } else if (command === 'lock') {
    await setPassword(client, user.id, await hashPassword(crypto.randomBytes(64).toString('hex')));
    message = `Locked ${email}. A linked Google account, if any, can still sign in.`;
  } else if (command === 'reset-password') {
    const temporary = generateTemporaryPassword();
    const hash = await hashPassword(temporary);
    if ((await setPassword(client, user.id, hash)) === 0) {
      await client.query(`INSERT INTO better_auth_accounts (id, account_id, provider_id, user_id, password, updated_at) VALUES ($1, $2, 'credential', $2, $3, now())`, [crypto.randomUUID(), user.id, hash]);
    }
    message = `Password reset for ${email}. Shown once, stored nowhere in plain text.\nTemporary password: ${temporary}`;
  } else if (command === 'confirm-email') {
    await client.query('UPDATE better_auth_users SET email_verified = true, updated_at = now() WHERE id = $1', [user.id]);
    message = `${email} is confirmed.`;
  } else {
    await client.query('DELETE FROM better_auth_two_factors WHERE user_id = $1', [user.id]);
    await client.query('UPDATE better_auth_users SET two_factor_enabled = false, updated_at = now() WHERE id = $1', [user.id]);
    message = `Two-factor is off for ${email}. Staff access stays closed until they turn it on again.`;
  }
  const { rowCount: sessions } = await client.query('DELETE FROM better_auth_sessions WHERE user_id = $1', [user.id]);
  await client.query(`INSERT INTO audit_logs (id, action, target, meta) VALUES ($1, $2, $3, $4)`, [crypto.randomUUID(), `cli.${command}`, user.id, JSON.stringify(role ? { role } : {})]);
  return `OK: ${message}\nSessions ended: ${sessions}.`;
}

async function main() {
  const [command, rawEmail, role] = process.argv.slice(2);
  if (!COMMANDS.includes(command) || !rawEmail) throw new UsageError('Choose a command and an email.');
  if (command === 'set-role' && !ROLES.includes(role)) throw new UsageError(`Unknown role "${role ?? ''}".`);
  if (!process.env.DATABASE_URL) throw new UsageError('DATABASE_URL is not set.');
  assertDatabaseAllowed(process.env.DATABASE_URL);
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query('BEGIN');
    const result = await run(client, command, rawEmail.trim().toLowerCase(), command === 'set-role' ? role : undefined);
    await client.query('COMMIT');
    console.log(result);
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(`Error: ${error instanceof Error ? error.message : error}`);
  if (error instanceof UsageError) console.error(`\nUsage: node --env-file=.env scripts/manage-user.mjs <${COMMANDS.join('|')}> <email> [role]`);
  process.exit(1);
});
