import type { DataLicence } from '@/generated/prisma/enums';
import { env } from './env';

/**
 * The regulatory switch. SEBI's Research Analyst Regulations define a "research report" broadly
 * (any opinion providing a basis for an investment decision), so anything that looks like one is
 * free-beta only, or off, until a registration number is configured. See docs/adr/ADR-0004-regulatory-switch.md.
 */
export function policy() {
  const registered = Boolean(env().SEBI_RA_REGISTRATION);
  return {
    registered,
    registrationNumber: env().SEBI_RA_REGISTRATION ?? null,
    /** Taking money is blocked in production until registration. */
    canSellPlans: registered || env().NODE_ENV !== 'production',
    canChargeForDeepMemo: registered,
    canPublishModelPortfolios: registered,
    /** Never, in any mode: this product does not issue calls, targets, sizing or stop-losses. */
    canGiveRecommendations: false as const,
  };
}

/**
 * Which shared rows may be shown. UNLICENSED and TEST data can never be served in production. USER is never here: what one
 * person uploaded is found only by its owner, through `visibleFiling` for documents and src/server/reports for figures.
 */
export function visibleLicences(): DataLicence[] {
  return env().NODE_ENV === 'production' ? ['PUBLIC', 'COMMERCIAL'] : env().NODE_ENV === 'test' ? ['PUBLIC', 'COMMERCIAL', 'UNLICENSED', 'TEST'] : ['PUBLIC', 'COMMERCIAL', 'UNLICENSED'];
}

export const AI_DISCLOSURE = 'Written by AI from the sources shown. Numbers are calculated by code. For research and education only; not investment advice or a recommendation to buy, sell or hold.';
