import 'server-only';
import { LangfuseSpanProcessor } from '@langfuse/otel';
import { LangfuseVercelAiSdkIntegration } from '@langfuse/vercel-ai-sdk';
import { BasicTracerProvider, type SpanProcessor } from '@opentelemetry/sdk-trace-base';
import { registerTelemetry } from 'ai';
import { env } from '@/server/env';
import { RedactingSpanProcessor } from './redact';

/**
 * Traces go through a private tracer provider, not the global one. Sentry owns the global one, and
 * this way only AI SDK spans can ever reach Langfuse, each through the redacting processor.
 */
export function createAiTelemetry(exportTo: SpanProcessor) {
  const provider = new BasicTracerProvider({ spanProcessors: [new RedactingSpanProcessor(exportTo)] });
  return { provider, integration: new LangfuseVercelAiSdkIntegration({ tracer: provider.getTracer('ai') }) };
}

let provider: BasicTracerProvider | undefined;
/** Does nothing until both keys are set. */
export function initLangfuse(): boolean {
  const e = env();
  if (provider || !e.LANGFUSE_PUBLIC_KEY || !e.LANGFUSE_SECRET_KEY) return provider !== undefined;
  const telemetry = createAiTelemetry(new LangfuseSpanProcessor({
    publicKey: e.LANGFUSE_PUBLIC_KEY, secretKey: e.LANGFUSE_SECRET_KEY, baseUrl: e.LANGFUSE_BASE_URL, environment: e.NODE_ENV, mediaUploadEnabled: false,
  }));
  provider = telemetry.provider;
  registerTelemetry(telemetry.integration);
  return true;
}
/** Serverless instances freeze after a response, so spans must be sent before that. Never fails a request. */
export async function flushTraces(): Promise<void> { await provider?.forceFlush().catch(() => undefined); }
