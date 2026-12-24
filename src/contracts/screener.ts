import { z } from 'zod';
import { isMetricKey } from './metrics.ts';

export const screenFilterSchema = z.object({ metricKey: z.string().refine(isMetricKey, 'Unknown metric'), operator: z.enum(['GTE', 'LTE', 'GT', 'LT']), value: z.number().finite() });
export const screenQuerySchema = z.object({
  country: z.enum(['IN', 'US', 'ALL']).default('ALL'), sectors: z.array(z.string().max(80)).max(20).default([]),
  filters: z.array(screenFilterSchema).max(12).default([]), sort: z.object({ metricKey: z.string().refine(isMetricKey), direction: z.enum(['asc', 'desc']) }).optional(),
  page: z.number().int().min(1).max(500).default(1), pageSize: z.number().int().min(5).max(100).default(25),
});
export type ScreenQuery = z.infer<typeof screenQuerySchema>;
export const naturalScreenRequestSchema = z.object({ text: z.string().trim().min(3).max(300) });
export interface ParsedScreen { query: ScreenQuery; understood: string[]; notUnderstood: string[] }
