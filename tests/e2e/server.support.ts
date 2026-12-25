import { spawn } from 'node:child_process';
import { createServer, type AddressInfo } from 'node:net';

/** Runs the same production build once more with other settings, on a free port: a fixed one may belong to another program, whose answers would look like ours. */
export async function withServer(env: Record<string, string>, work: (url: string) => Promise<void>): Promise<void> {
  const port = await new Promise<number>((resolve) => { const probe = createServer().listen(0, () => { const { port: free } = probe.address() as AddressInfo; probe.close(() => resolve(free)); }); });
  const url = `http://localhost:${port}`;
  const server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(port)], { env: { ...process.env, NEXT_PUBLIC_APP_URL: url, AI_GATEWAY_API_KEY: '', ...env } as NodeJS.ProcessEnv, stdio: 'ignore' });
  try {
    for (let i = 0; ; i += 1) { if (await fetch(`${url}/api/health`).then((r) => r.ok, () => false)) break; if (i > 60) throw new Error('The test server did not start'); await new Promise((r) => setTimeout(r, 500)); }
    await work(url);
  } finally { server.kill(); }
}
