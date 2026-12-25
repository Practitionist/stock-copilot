import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { describe, it } from 'node:test';

/** Runs the command as a person would, with only these settings. No database or provider is reached. */
function run(args: string[], settings: Record<string, string> = {}) {
  const r = spawnSync(process.execPath, ['--conditions=react-server', '--import', 'tsx', 'evals/run.ts', ...args], { encoding: 'utf8', env: { PATH: process.env.PATH, DATABASE_URL: 'postgresql://x:x@db.example.test/x', BETTER_AUTH_SECRET: 'x'.repeat(32), ...settings } as unknown as NodeJS.ProcessEnv });
  return { code: r.status, said: r.stderr };
}
describe('npm run eval', () => {
  it('refuses to run live without a key, for every set', () => {
    for (const set of ['recorded', 'india', 'hard', 'reports']) { const r = run(['--live', `--set=${set}`]); assert.equal(r.code, 2); assert.match(r.said, /cannot run[^]*Set AI_GATEWAY_API_KEY/); }
  });
  it('refuses an option it does not know, before anything is spent', () => {
    for (const [args, why] of [[['--live', '--cpa=1'], /cpa/], [['--set=indai'], /must be one of/], [['--live', '--cap=0'], /above 0/], [['--sample=x'], /whole number/], [['--live', '--sample='], /whole number/], [['--live', '--sample=1.5'], /whole number/], [['--live', '--sample=0.5'], /whole number/], [['--live', '--sample=0'], /whole number/], [['--live', '--only='], /--only/], [['--live', '--only=ch-,'], /--only/], [['--live', '--only=ch-, ,pb-'], /--only/], [['--live', '--out='], /--out/], [['--live', '--cap='], /above 0/], [['--live', '--set='], /must be one of/], [['--live', '--repeat=0'], /whole number/], [['--live', '--compare='], /model ids/], [['--live', '--compare=a/b,a/b'], /different model ids/], [['--live', '--compare=haiku'], /model ids/], [['--compare=a/b'], /needs --live/], [['--live', '--compare=a/b', '--repeat=2'], /two separate runs/], [['--live', '--allow-training'], /only goes with --compare/]] as const) { const r = run([...args], { AI_GATEWAY_API_KEY: 'none' }); assert.equal(r.code, 2); assert.match(r.said, why); }
  });
  it('makes its people only in a local database', () => {
    const r = run(['--live', '--set=india'], { AI_GATEWAY_API_KEY: 'none' });
    assert.equal(r.code, 2);
    assert.match(r.said, /only runs on a local database/);
  });
});
