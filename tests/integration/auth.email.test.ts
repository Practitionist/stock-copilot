import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { Browser, PASSWORD, closeDb, uniqueEmail } from './auth.support.ts';

// Email switched on, for this file only. It must be set before anything reads the environment.
Object.assign(process.env, { AUTH_EMAIL_ENABLED: 'true', RESEND_API_KEY: 're_fixture', RESEND_FROM_EMAIL: 'fixture@example.test' });
const sent: { to: string; subject: string }[] = [];
globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
  const { to, subject } = JSON.parse(String(init?.body)) as { to: string | string[]; subject: string };
  sent.push({ to: [to].flat()[0], subject });
  return Response.json({ id: 'fixture' });
}) as typeof fetch;
after(closeDb);

describe('sign-up with email on', () => {
  it('answers the same for a new and a taken address, and tells only the owner', async () => {
    const email = uniqueEmail('taken');
    const attempt = async (to: string) => { const b = new Browser(); return { ...(await b.auth('/sign-up/email', { name: 'E', email: to, password: PASSWORD })), cookies: b.cookies.size }; };
    const [first, again, other] = [await attempt(email), await attempt(email), await attempt(uniqueEmail('fresh'))];
    const shape = (r: typeof first) => JSON.stringify([r.status, r.cookies, r.body?.token, Object.keys(r.body?.user as object).sort()]);
    assert.equal(first.status, 200);
    assert.equal(shape(again), shape(first));
    assert.equal(shape(again), shape(other));
    assert.deepEqual(sent.filter((s) => s.to === email).map((s) => s.subject), ['Confirm your email address', 'You already have an account']);
  });
});
