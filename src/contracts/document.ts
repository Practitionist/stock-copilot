import { z } from 'zod';

/** A person's own document: uploaded, or read from a link. */
export const DOCUMENT_TYPES = ['QUARTERLY_REPORT', 'TRANSCRIPT', 'PRESENTATION', 'ANNUAL_REPORT', 'OTHER'] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];
export const DOCUMENT_TYPE_NAMES: Record<DocumentType, string> = { QUARTERLY_REPORT: 'Results', TRANSCRIPT: 'Call transcript', PRESENTATION: 'Presentation', ANNUAL_REPORT: 'Annual report', OTHER: 'Other document' };
export const MAX_ASKED_DOCUMENTS = 5;

/** What is shown when it is opened: its own words, chosen by rules, and questions it can answer. */
export const openingSchema = z.object({
  /** Made by these rules. An older one is made again. */ v: z.literal(3),
  points: z.array(z.object({ about: z.string(), quote: z.string(), page: z.number().nullable(), /** Who says it, in a transcript. */ who: z.string().nullable() })),
  questions: z.array(z.string()),
});
export type Opening = z.infer<typeof openingSchema>;

/** A document a question goes to. `tokens`: how long its text is. */
export interface AskedDocument { id: string; title: string; type: DocumentType; instrumentId: string | null; companyName: string | null; periodEnd: string | null; date: string | null; tokens: number }

export interface DocumentView {
  id: string; title: string; type: DocumentType;
  company: { /** Null when it is not in our list. */ id: string | null; name: string } | null;
  periodEnd: string | null; /** When it was published or said. */ date: string | null; sourceUrl: string | null; /** We hold the file, so it can be downloaded. */ hasFile: boolean;
  opening: Opening;
  /** "You have two calls of Wipro". Null without another document of this company about another period. */
  compare: string | null;
  /** Other documents of the same kind and company, newest first. They can be asked about together. */
  siblings: { id: string; title: string; periodEnd: string | null }[];
}

const day = z.iso.date().nullable();
export const documentChangeSchema = z.object({
  title: z.string().trim().min(1).max(200), type: z.enum(DOCUMENT_TYPES), instrumentId: z.string().max(40).nullable(), companyName: z.string().trim().max(120).nullable(), periodEnd: day, date: day,
}).partial();
export type DocumentChange = z.infer<typeof documentChangeSchema>;
export const documentLinkSchema = z.object({ url: z.string().trim().min(1).max(4000), instrumentId: z.string().max(40).nullish() });
