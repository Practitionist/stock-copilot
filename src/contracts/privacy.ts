import { z } from 'zod';
export const consentPurposes = ['ACCOUNT', 'RESEARCH_TERMS', 'AI_PROCESSING', 'EMAIL_UPDATES'] as const;
export type ConsentPurpose = (typeof consentPurposes)[number];
export const NOTICE_VERSION = '2026-12-25.2';
export const privacyRequestSchema = z.object({ type: z.enum(['CORRECTION', 'GRIEVANCE']), details: z.string().trim().min(10).max(2000) });
export const eraseRequestSchema = z.object({ confirm: z.literal('DELETE MY ACCOUNT') });
export const nomineeSchema = z.object({ name: z.string().trim().min(2).max(120), contact: z.string().trim().min(5).max(200) });
export interface DataCategory { id: string; label: string; purpose: string; count: number; canDelete: boolean; retention: string; processors: string[] }
export interface PrivacyOverview { categories: DataCategory[]; consents: { purpose: ConsentPurpose; granted: boolean; at: string | null; required: boolean }[]; requests: { id: string; type: string; status: string; dueAt: string; createdAt: string }[]; nominee: { name: string; contact: string } | null }
