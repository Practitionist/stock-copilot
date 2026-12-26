import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import { Browser, blockNetwork, call, closeDb, seedCatalogue, signUp, signUpStaff } from './auth.support.ts';

/**
 * Who may use each API route. Every route.ts under src/app/api must be listed for every method it exports.
 *   public    anyone                       session   anyone signed in
 *   business  business_admin only          staff     staff_engineer only
 *   secret    machines with a key: people are refused, whoever they are
 *   auth      Better Auth decides; see auth.test.ts
 */
type Access = 'public' | 'session' | 'business' | 'staff' | 'secret' | 'auth';
const EXPECTED: Record<string, Access> = {
  'GET /auth/[...all]': 'auth', 'POST /auth/[...all]': 'auth',
  'GET /account': 'session', 'POST /account/onboarding': 'session', 'PATCH /account/preferences': 'session',
  'POST /billing/webhook': 'secret',
  'GET /billing/allowance': 'session', 'GET /billing/payments': 'session', 'POST /billing/checkout': 'session', 'POST /billing/cancel': 'session',
  'GET /privacy': 'session', 'GET /privacy/export': 'session', 'POST /privacy/consents': 'session', 'POST /privacy/requests': 'session', 'POST /privacy/erase': 'session', 'PUT /privacy/nominee': 'session', 'DELETE /privacy/nominee': 'session',
  'GET /admin/kpis': 'business', 'GET /admin/customers': 'business', 'GET /admin/customers/[id]': 'business', 'POST /admin/customers/[id]/allowance': 'business',
  'GET /admin/plans': 'business', 'PATCH /admin/plans/[id]': 'business', 'PATCH /admin/prices/[id]': 'business', 'PUT /admin/packs/[id]': 'business',
  'GET /admin/corrections': 'business', 'POST /admin/corrections': 'business', 'PATCH /admin/corrections/[id]': 'business', 'DELETE /admin/corrections/[id]': 'business',
  'GET /admin/privacy-requests': 'business', 'PATCH /admin/privacy-requests/[id]': 'business',
  'POST /admin/test-questions': 'business', 'PATCH /admin/test-questions/[id]': 'business', 'DELETE /admin/test-questions/[id]': 'business', 'POST /admin/test-questions/[id]/run': 'business',
  'GET /admin/system': 'staff', 'POST /admin/webhooks/[id]/retry': 'staff', 'POST /admin/webhooks/[id]/close': 'staff',
  'GET /health': 'public', 'GET /search': 'public', 'GET /companies/[id]/measures': 'session', 'GET /companies/[id]/questions': 'session', 'GET /cron/[job]': 'secret',
  'POST /copilot': 'session', 'POST /copilot/diff': 'session', 'GET /copilot/conversations': 'session', 'GET /copilot/conversations/[id]': 'session', 'DELETE /copilot/conversations/[id]': 'session', 'POST /copilot/runs/[id]/cancel': 'session',
  'GET /boards': 'session', 'POST /boards': 'session', 'GET /boards/[id]': 'session', 'PATCH /boards/[id]': 'session', 'DELETE /boards/[id]': 'session', 'POST /boards/[id]/operations': 'session', 'POST /boards/[id]/undo': 'session', 'POST /boards/[id]/redo': 'session',
  'GET /boards/[id]/share': 'session', 'POST /boards/[id]/share': 'session', 'DELETE /boards/[id]/share': 'session', 'POST /shared': 'session', 'DELETE /copilot/plans/[id]': 'session',
  'GET /runs/[id]': 'session', 'DELETE /runs/[id]': 'session',
  'GET /theses': 'session', 'POST /theses': 'session', 'POST /theses/draft': 'session', 'GET /theses/[id]': 'session', 'PATCH /theses/[id]': 'session', 'DELETE /theses/[id]': 'session', 'POST /theses/[id]/recheck': 'session',
  'POST /whats-new/seen': 'session',
  'GET /notifications': 'session', 'PATCH /notifications': 'session', 'PATCH /notifications/[id]': 'session',
  // Anyone signed in sees the live lenses; ?scope=admin is refused for others and is covered in lenses.test.ts.
  'GET /lenses': 'session', 'POST /lenses': 'business', 'POST /lenses/samples': 'business', 'GET /lenses/[id]': 'business', 'DELETE /lenses/[id]': 'business', 'POST /lenses/[id]/deactivate': 'business', 'POST /lenses/[id]/versions': 'business', 'POST /lenses/[id]/versions/[versionId]/test': 'business', 'POST /lenses/[id]/versions/[versionId]/activate': 'business',
  'GET /documents': 'session', 'POST /documents': 'session', 'DELETE /documents/[id]': 'session', 'GET /documents/[id]': 'session', 'PATCH /documents/[id]': 'session', 'POST /documents/link': 'session', 'GET /documents/[id]/file': 'session', 'GET /documents/[id]/figures': 'session', 'POST /documents/[id]/figures': 'session', 'PUT /documents/[id]/figures': 'session', 'DELETE /documents/[id]/figures': 'session', 'POST /documents/[id]/figures/confirm': 'session', 'POST /documents/upload-token': 'session', 'POST /documents/complete': 'session',
};

const who = ['anon', 'investor', 'business_admin', 'staff_engineer'] as const;
type Who = (typeof who)[number];
const ALLOWED: Record<Exclude<Access, 'auth'>, readonly Who[]> = {
  public: who, session: ['investor', 'business_admin', 'staff_engineer'], business: ['business_admin'], staff: ['staff_engineer'], secret: [],
};
const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;

const root = path.join(process.cwd(), 'src/app/api');
const routes = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f) => path.basename(f) === 'route.ts').sort();
const found: { key: string; method: string; route: string; handler: unknown }[] = [];
const browsers = {} as Record<Who, Browser>;

before(async () => {
  await seedCatalogue();
  for (const file of routes) {
    const exports = (await import(pathToFileURL(path.join(root, file)).href)) as Record<string, unknown>;
    const route = `/${path.dirname(file).split(path.sep).filter((part) => !part.startsWith('(') && part !== '.').join('/')}`;
    for (const method of METHODS) if (typeof exports[method] === 'function') found.push({ key: `${method} ${route}`, method, route, handler: exports[method] });
  }
  browsers.anon = new Browser();
  browsers.investor = (await signUp()).browser;
  browsers.business_admin = (await signUpStaff('business_admin')).browser;
  browsers.staff_engineer = (await signUpStaff('staff_engineer')).browser;
  blockNetwork();
});
after(closeDb);

describe('route permissions', () => {
  it('every route has a declared expectation, and every expectation a route', () => {
    assert.deepEqual(found.map((f) => f.key).filter((k) => !(k in EXPECTED)), [], 'Declare who may use these routes in EXPECTED');
    assert.deepEqual(Object.keys(EXPECTED).filter((k) => !found.some((f) => f.key === k)), [], 'These routes no longer exist');
  });

  it('lets in exactly the right people', async () => {
    const problems: string[] = [];
    for (const { key, method, route, handler } of found) {
      const access = EXPECTED[key];
      if (!access || access === 'auth') continue;
      for (const person of who) {
        const params: Record<string, string> = {};
        const url = route.replace(/\[(?:\.\.\.)?(\w+)\]/g, (_, name: string) => (params[name] = 'does-not-exist'));
        // An empty body: allowed people get as far as a validation or not-found answer, and nothing is changed.
        const r = await call(handler, browsers[person].request(`/api${url}`, method, ['GET', 'HEAD'].includes(method) ? undefined : {}), params);
        // Routes may answer 403 for other reasons, such as missing consent. Only these two mean "wrong person".
        const refused = r.status === 401 || (r.status === 403 && r.body.error?.message === 'You do not have access to this.');
        if (access === 'secret') { if (![401, 403, 503].includes(r.status)) problems.push(`${key} as ${person}: expected a refusal, got ${r.status}`); continue; }
        if (ALLOWED[access].includes(person)) { if (refused || r.status === 500) problems.push(`${key} as ${person}: expected access, got ${r.status}`); }
        else if (r.status !== (person === 'anon' ? 401 : 403) || !refused) problems.push(`${key} as ${person}: expected a refusal, got ${r.status}`);
      }
    }
    assert.deepEqual(problems, []);
  });

  it('refuses writes sent from another site', async () => {
    const { handler } = found.find((f) => f.key === 'POST /billing/checkout')!;
    const r = await call(handler, browsers.investor.request('/api/billing/checkout', 'POST', {}, { origin: 'https://evil.example' }));
    assert.equal(r.status, 403);
  });
});
