/**
 * Loaded before the test server starts (NODE_OPTIONS=--import). Stands in for the AI Gateway: it looks one figure up with
 * the real tools and writes a short answer that cites it. It says nothing about how good a real model is.
 */
const real = globalThis.fetch;
const usage = { inputTokens: { total: 1000, noCache: 1000 }, outputTokens: { total: 200, text: 200 } };
const reply = (content, reason = 'stop') => Response.json({ content, finishReason: { unified: reason }, usage, warnings: [] });

globalThis.fetch = async (input, init) => {
  const url = String(input instanceof Request ? input.url : input);
  if (!url.startsWith('https://ai-gateway.vercel.sh/')) return real(input, init);
  if (!url.endsWith('/language-model')) return Response.json({ error: { message: 'not in this test' } }, { status: 503 });
  const { prompt } = JSON.parse(String(init?.body ?? (await input.text())));
  const said = prompt.flatMap((m) => (typeof m.content === 'string' ? [m.content] : m.content.map((p) => p.text ?? p.output?.value ?? ''))).map((t) => (typeof t === 'string' ? t : JSON.stringify(t))).join('\n');
  await new Promise((r) => setTimeout(r, 150));
  if (said.includes('ANSWER TEXT\n')) return reply([{ type: 'text', text: JSON.stringify({ advice: false }) }]);
  const [fact, before] = [...said.matchAll(/^(f\d+) \| ([^|]+) \| (-?[\d.,]+%)/gm)];
  if (!fact) return reply([{ type: 'tool-call', toolCallId: 'c1', toolName: 'getFacts', input: JSON.stringify({ instrumentId: /[A-Z]+:[A-Z0-9]+(?= \|)/.exec(said)?.[0] ?? 'NASDAQ:AAPL', metricKeys: ['net_margin'], periods: 2 }) }], 'tool-calls');
  const [, id, , value] = fact;
  // Only these titles survive our checks. Which one it is shows whether the guide reached the model.
  const title = /^LENS: /m.test(said) ? 'Returns and margins' : 'Growth and profit';
  return reply([{ type: 'text', text: JSON.stringify({ asksForAdvice: false, headline: `Net margin was ${value} in the latest year.`, headlineCitationIds: [id], sections: [{ title, blocks: [before ? { text: `Net margin was ${before[3]} a year earlier.`, citationIds: [before[1]] } : { text: `Of each sale, ${value} was left as profit.`, citationIds: [id] }] }], gaps: [], followUps: [] }) }]);
};
