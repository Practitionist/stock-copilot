import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ErrorEvent } from '@sentry/nextjs';
import { LangfuseSpanProcessor } from '@langfuse/otel';
import { InMemorySpanExporter } from '@opentelemetry/sdk-trace-base';
import { registerTelemetry } from 'ai';
import { runCopilot } from '../ai/agents/copilot.ts';
import { EXAMPLE, fakeDeps } from '../ai/testing/fixtures.ts';
import { mockRuntime } from '../ai/testing/mock-model.ts';
import { evaluateAlerts, type AlertStats } from './alerts.ts';
import { createAiTelemetry } from './langfuse.ts';
import { isAllowedAttribute } from './redact.ts';
import { scrubBreadcrumb, scrubEvent, sentryOptions } from './sentry.ts';

describe('AI traces', () => {
  it('leave without question, answer, filing or holding text', async () => {
    const exporter = new InMemorySpanExporter();
    const { provider, integration } = createAiTelemetry(new LangfuseSpanProcessor({ publicKey: 'pk-test', secretKey: 'sk-test', exporter, exportMode: 'immediate', mediaUploadEnabled: false }));
    registerTelemetry(integration);
    const SECRET = { question: 'zebraquestion about my retirement money', answer: 'In the period shown here,', user: 'zebrauser-42' };
    const { runtime } = mockRuntime([
      { tools: [{ name: 'getFacts', input: { instrumentId: EXAMPLE.id, metricKeys: ['roce'], periods: 1 } }] },
      { tools: [{ name: 'getPortfolio', input: {} }, { name: 'searchFilings', input: { query: 'receivables zebratoolinput', instrumentIds: [EXAMPLE.id] } }] },
      { json: { headline: `${SECRET.answer} ROCE was 21.4%.`, headlineCitationIds: ['f1'], sections: [{ title: 'Returns', blocks: [{ text: `${SECRET.answer} ROCE was 21.4%.`, citationIds: ['f1'] }] }], gaps: [], followUps: [] } },
    ]);
    const deps = fakeDeps({ runtime });
    const holdings = deps.workspace.getHoldings;
    deps.workspace.getHoldings = () => holdings('user-1');
    const result = await runCopilot({
      allowEmbedding: true, runId: 'run-trace-1', userId: SECRET.user, question: SECRET.question, depth: 'quick', instruments: [EXAMPLE], includePortfolio: true, reframe: false, lens: { slug: 'cash', version: 2, title: 'zebralens', body: 'zebralensbody' },
      history: [{ role: 'user', content: 'zebrahistory' }], signal: new AbortController().signal, onProgress: () => undefined, onStep: () => undefined,
    }, deps);
    assert.equal(result.outcome, 'VERIFIED');
    await provider.forceFlush();
    const spans = exporter.getFinishedSpans();
    assert.ok(spans.length >= 4, `expected spans, got ${spans.length}`);
    const sent = JSON.stringify(spans.map((s) => ({ name: s.name, attributes: s.attributes, events: s.events, status: s.status, links: s.links })));
    for (const text of ['zebra', 'period shown here', 'retirement', 'Example Industries', 'NSE:EXAMPLE', 'share of your holdings', '21.4', 'Receivables rose', 'You are the research assistant', 'filing_text']) assert.ok(!sent.includes(text), `leaked: ${text}`);
    // The useful parts are still there.
    assert.ok(sent.includes('run-trace-1'), 'run id');
    assert.ok(sent.includes('quick.agent'), 'function id');
    assert.ok(sent.includes('getPortfolio'), 'tool name');
    assert.ok(/usage/.test(sent), 'token usage');
  });
  it('drops anything not on the list, even under an allowed key when it is prose', () => {
    assert.equal(isAllowedAttribute('gen_ai.usage.input_tokens', 12), true);
    assert.equal(isAllowedAttribute('gen_ai.input.messages', '[]'), false);
    assert.equal(isAllowedAttribute('ai.prompt', 'x'), false);
    assert.equal(isAllowedAttribute('some.future.attribute', 1), false);
    assert.equal(isAllowedAttribute('gen_ai.response.model', 'x'.repeat(500)), false);
  });
});

describe('Sentry', () => {
  it('collects no personal data and scrubs what is left', () => {
    const o = sentryOptions('https://x@example.invalid/1', 'test');
    assert.equal(o.dataCollection.userInfo, false);
    assert.deepEqual(o.dataCollection.httpBodies, []);
    const event = {
      type: undefined, message: 'failed for a.b@example.com', user: { id: 'u1', email: 'a.b@example.com' }, extra: { question: 'zebra' }, server_name: 'host',
      request: { method: 'POST', url: 'https://site/api/copilot?q=zebra', cookies: { s: 'zebra' }, data: 'zebra', headers: { cookie: 'zebra' } },
      exception: { values: [{ type: 'Error', value: 'Invalid value "zebra zebra zebra zebra zebra" at postgres://user:pw@host/db', stacktrace: { frames: [{ filename: 'a.ts', vars: { q: 'zebra' } }] } }] },
      breadcrumbs: [{ category: 'console', message: 'zebra' }, { category: 'fetch', data: { url: '/api/x?q=zebra', method: 'GET', status_code: 200 } }],
    } as unknown as ErrorEvent;
    const sent = JSON.stringify(scrubEvent(event));
    assert.ok(!/zebra|example\.com|user:pw|"u1"/.test(sent), sent);
    assert.ok(sent.includes('a.ts') && sent.includes('/api/x'));
    assert.equal(scrubBreadcrumb({ category: 'ui.input', message: 'typed' }), null);
  });
});

describe('alerts', () => {
  const quiet: AlertStats = { answers24h: 100, firstPass24h: 95, factsOnlyAfterAi24h: 2, failed24h: 0, avgCostMicroUsd24h: 1700, avgCostMicroUsdPrior7d: 1600, spentTodayMicroUsd: 1e6, budgetMicroUsd: 1e7, failedJobs24h: [], failedWebhooks24h: 0, metricsAgeHours: 5, injectionsRemoved24h: 0 };
  const ids = (over: Partial<AlertStats>) => evaluateAlerts({ ...quiet, ...over }).map((a) => `${a.id}:${a.severity}`);
  it('stays quiet on a normal day and on too little data', () => { assert.deepEqual(ids({}), []); assert.deepEqual(ids({ answers24h: 5, firstPass24h: 0, factsOnlyAfterAi24h: 5 }), []); });
  it('raises each condition', () => {
    assert.deepEqual(ids({ firstPass24h: 70 }), ['validator_pass_rate:WATCH']);
    assert.deepEqual(ids({ firstPass24h: 40 }), ['validator_pass_rate:ACTION']);
    assert.deepEqual(ids({ factsOnlyAfterAi24h: 30 }), ['facts_only_rate:ACTION']);
    assert.deepEqual(ids({ failed24h: 10 }), ['failure_rate:WATCH']);
    assert.deepEqual(ids({ avgCostMicroUsd24h: 4000 }), ['cost_spike:WATCH']);
    assert.deepEqual(ids({ spentTodayMicroUsd: 1.1e7 }), ['budget:ACTION']);
    assert.deepEqual(ids({ failedJobs24h: [{ name: 'refresh', count: 1 }], failedWebhooks24h: 1, metricsAgeHours: 100, injectionsRemoved24h: 2 }), ['job_failed:WATCH', 'webhook_failed:ACTION', 'data_stale:WATCH', 'injection_seen:WATCH']);
  });
});
