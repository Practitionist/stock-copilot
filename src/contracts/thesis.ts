import { z } from 'zod';
import type { Citation } from './common.ts';
import type { InstrumentRef } from './company.ts';
import { isMetricKey } from './metrics.ts';

export const claimInputSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('METRIC'), text: z.string().trim().min(3).max(300), metricKey: z.string().refine(isMetricKey, 'Unknown metric'), operator: z.enum(['GTE', 'LTE', 'GT', 'LT']), threshold: z.number().finite(), periodType: z.enum(['ANNUAL', 'QUARTER']) }),
  z.object({ kind: z.literal('TEXT'), text: z.string().trim().min(3).max(300) }),
]);
export const thesisInputSchema = z.object({ instrumentId: z.string().max(40), title: z.string().trim().min(3).max(120), summary: z.string().trim().max(1500), claims: z.array(claimInputSchema).min(1).max(8) });
export type ThesisInput = z.infer<typeof thesisInputSchema>;
export type ClaimStatus = 'UNCHECKED' | 'HOLDS' | 'WEAKENING' | 'BROKEN' | 'NO_DATA';
export type ThesisStatusValue = 'DRAFT' | 'INTACT' | 'WATCH' | 'BROKEN' | 'ARCHIVED';
export interface ClaimView { id: string; text: string; kind: 'METRIC' | 'TEXT'; metricKey: string | null; operator: string | null; threshold: number | null; /** Which figures a number claim is checked against. Null for claims in words. */ periodType: 'ANNUAL' | 'QUARTER' | null; status: ClaimStatus; history: { result: ClaimStatus; observed: number | null; explanation: string; evidence: Citation[]; checkedAt: string }[] }
export interface ThesisView { id: string; instrument: InstrumentRef; title: string; summary: string; status: ThesisStatusValue; lastCheckedAt: string | null; createdAt: string; claims: ClaimView[] }
