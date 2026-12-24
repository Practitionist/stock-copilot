import type { ErrorCode } from '@/contracts';
const STATUS: Record<ErrorCode, number> = { UNAUTHENTICATED: 401, FORBIDDEN: 403, NOT_FOUND: 404, INVALID_INPUT: 400, RATE_LIMITED: 429, ALLOWANCE_EXHAUSTED: 402, PLAN_LIMIT: 402, CONFLICT: 409, NOT_CONFIGURED: 503, REGULATORY_GATE: 403, UNAVAILABLE: 503, INTERNAL: 500 };
/** `message` is shown to users: say what happened and what to do. Never put internals in it. */
export class AppError extends Error {
  readonly status: number;
  constructor(readonly code: ErrorCode, message: string, readonly details?: unknown) { super(message); this.name = 'AppError'; this.status = STATUS[code]; }
}
