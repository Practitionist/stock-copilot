import type { Context } from '@opentelemetry/api';
import type { ReadableSpan, Span, SpanProcessor } from '@opentelemetry/sdk-trace-base';

/**
 * The last gate before a trace leaves our system. It is an allow-list: an attribute is sent only if
 * its key is known to hold an id, a name we chose, or a count. Everything else, including anything a
 * future SDK version starts to record, is dropped. Events and error messages are dropped too, because
 * provider errors can echo a prompt.
 */
const ALLOWED = [
  /^gen_ai\.(?:operation\.name|system|provider\.name|request\.(?:model|max_tokens|temperature)|response\.(?:model|finish_reasons)|usage\.[\w.]+|agent\.name|tool\.(?:name|type)|output\.type)$/,
  /^ai\.(?:operationId|model\.(?:id|provider)|response\.(?:finishReason|model|msToFinish|avgCompletionTokensPerSecond)|usage\.[\w.]+|telemetry\.functionId|toolCall\.name|settings\.(?:maxRetries|maxOutputTokens))$/,
  /^(?:operation\.name|resource\.name|error\.type|server\.(?:address|port))$/,
  /^langfuse\.(?:environment|release|internal\.[\w.]+|observation\.(?:type|level|model\.name|usage_details|cost_details|completion_start_time|metadata\.(?:runId|prompts)))$/,
  /^(?:ai\.settings\.(?:context|runtimeContext)|ai\.telemetry\.metadata)\.(?:runId|prompts)$/,
];
/** Even an allowed key may not carry prose. */
const MAX_LENGTH = 200;
export const isAllowedAttribute = (key: string, value: unknown) =>
  ALLOWED.some((p) => p.test(key)) && (typeof value === 'number' || typeof value === 'boolean' || (typeof value === 'string' && value.length <= MAX_LENGTH) || (Array.isArray(value) && value.length <= 10 && value.every((v) => typeof v === 'string' && v.length <= 60)));

/** Span names are built by the SDK from our function ids, model ids and tool names. Anything else is renamed. */
const safeName = (name: string) => (/^[\w.:/ @-]{1,100}$/.test(name) ? name : 'ai.operation');

export function redactSpan(span: ReadableSpan): ReadableSpan {
  const attributes = Object.fromEntries(Object.entries(span.attributes).filter(([k, v]) => isAllowedAttribute(k, v)));
  return Object.create(span, {
    name: { value: safeName(span.name), enumerable: true }, attributes: { value: attributes, enumerable: true, writable: true }, events: { value: [], enumerable: true }, links: { value: [], enumerable: true },
    status: { value: { code: span.status.code }, enumerable: true },
  }) as ReadableSpan;
}

export class RedactingSpanProcessor implements SpanProcessor {
  constructor(private readonly next: SpanProcessor) {}
  onStart(span: Span, context: Context) { this.next.onStart(span, context); }
  onEnd(span: ReadableSpan) { this.next.onEnd(redactSpan(span)); }
  forceFlush() { return this.next.forceFlush(); }
  shutdown() { return this.next.shutdown(); }
}
