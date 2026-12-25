import type { Prisma } from '@/generated/prisma/client';
import { STATED } from '@/server/market/providers/bank-reports/figures';

/** Companies we hold no accounts of ourselves, so a person's own report is used. That includes a bank of which we have only the ratios it printed. */
export const WITHOUT_ACCOUNTS: Prisma.InstrumentWhereInput = { OR: [{ coverage: false }, { statements: { none: {} }, metrics: { some: { formulaVersion: STATED }, none: { formulaVersion: { not: STATED } } } }] };
