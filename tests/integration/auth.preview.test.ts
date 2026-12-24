import assert from 'node:assert/strict';
import { after, it } from 'node:test';
import { Browser, PASSWORD, closeDb, uniqueEmail } from './auth.support.ts';
import { handleAuth } from '@/server/auth/handler';

// A Vercel preview, for this file only. next.config.ts fixes these at build time; NEXT_PUBLIC_APP_URL is still production's.
const [BRANCH, BUILD] = ['https://app-git-fix.vercel.app', 'https://app-abc123.vercel.app'];
Object.assign(process.env, { PREVIEW_URLS: `${BRANCH} ${BUILD}`, NEXT_PUBLIC_APP_URL: 'https://app.example', VERCEL_PROJECT_PRODUCTION_URL: 'app.vercel.app' });
after(closeDb);

it('sign-in on a preview works at both its addresses and nowhere else', async () => {
  const email = uniqueEmail('preview');
  const post = async (origin: string, path: string, body: object) => {
    const request = new Request(`${origin}/api/auth${path}`, { method: 'POST', headers: { origin, host: new URL(origin).host, cookie: 'x=1', 'content-type': 'application/json', 'x-forwarded-for': new Browser().ip }, body: JSON.stringify(body) });
    return handleAuth(request);
  };
  assert.equal((await post(BRANCH, '/sign-up/email', { name: 'P', email, password: PASSWORD })).status, 200);
  for (const origin of [BRANCH, BUILD]) {
    const response = await post(origin, '/sign-in/email', { email, password: PASSWORD });
    assert.equal(response.status, 200, origin);
    assert.match(response.headers.get('set-cookie')!, /^__Secure-/);
  }
  for (const origin of ['https://app.example', 'https://app.vercel.app', 'https://other-git-fix.vercel.app', 'https://evil.example']) assert.equal((await post(origin, '/sign-in/email', { email, password: PASSWORD })).status, 403, origin);
});
