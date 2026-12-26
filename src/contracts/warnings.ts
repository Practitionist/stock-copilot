import { z } from 'zod';

/** What an annual report itself says about things people look at twice. Found by fixed rules. No verdict, no score. */
export const WARNING_IDS = ['opinion', 'emphasis', 'going-concern', 'key-matters', 'auditor-change', 'controls', 'dues', 'loans', 'fraud', 'defaults', 'related', 'pledge', 'contingent', 'tax', 'restated', 'exceptional', 'resigned', 'penalties'] as const;
export type WarningId = (typeof WARNING_IDS)[number];
/**
 * FOUND: the report says it. NONE: the report denies it in a whole sentence, and nothing we searched for points the other
 * way. LOOK: a denial for part of the subject, or a whole denial beside words that may point the other way. Such words alone are not shown: they give NOT_FOUND. NOT_FOUND: we did not find
 * anything we are sure of, so it may still be there. USUAL: every report of this kind has it.
 */
export type WarningState = 'FOUND' | 'LOOK' | 'NONE' | 'NOT_FOUND' | 'USUAL';
/** Whose words: the auditor on the company alone, the auditor on the whole group, the auditor of a group company whose accounts are printed too, or the company itself. */
export const WARNING_PLACES = { STANDALONE: 'Auditor, company alone', CONSOLIDATED: 'Auditor, whole group', SUBSIDIARY: 'Auditor of a group company', COMPANY: 'The company' } as const;
export type WarningPlace = keyof typeof WARNING_PLACES;

export const WARNINGS_VERSION = 4;
const quote = z.object({ page: z.number(), place: z.enum(['STANDALONE', 'CONSOLIDATED', 'SUBSIDIARY', 'COMPANY']), /** Exactly as it stands in the report. */ quote: z.string(),
  /** Set when an amount in it has no unit beside it: the unit its page or table gives, such as "₹ million", or null when we could not find one. */ unit: z.string().nullable().optional(),
  /** The page of the table that the words only announce. */ table: z.number().optional() });
export type WarningQuote = z.infer<typeof quote>;
/** "₹ 103,344" on a page in millions is read as a lakh of rupees. The figure stays as printed, and this says how to read it. */
export const unitNote = (q: WarningQuote): string | null => (q.unit === undefined ? null : q.unit ? `amounts in ${q.unit}, as the page says` : 'check the unit on the page');
/** Kept with the document, and deleted with it. */
export const warningsSchema = z.object({ v: z.literal(WARNINGS_VERSION), items: z.array(z.object({ id: z.enum(WARNING_IDS), found: z.array(quote), /** Whole denials. */ none: z.array(quote), /** Words that may point the other way. */ signs: z.array(quote), /** Denials for part of the subject. */ narrow: z.array(quote) })), /** We found an auditor's report in it. */ audited: z.boolean() });
export type WarningsIn = z.infer<typeof warningsSchema>;

/**
 * What each one is, and why people look at it. Provisional wording, kept here and nowhere else. It says what a thing means,
 * never that a company is good or bad.
 */
export const WARNING_TEXT: Record<WarningId, { title: string; why: string }> = {
  opinion: { title: 'The auditor’s opinion', why: 'The auditor says whether the accounts give a true and fair view. A “qualified” or “adverse” opinion means they disagree with part of the accounts, or all of them. It can also be about one company of the group.' },
  emphasis: { title: 'Points the auditor stresses', why: 'The auditor can point readers to a note without disagreeing with it. That note is worth reading in full.' },
  'going-concern': { title: 'Doubt about carrying on', why: 'Accounts assume that a business will carry on for at least a year. If there is serious doubt, the report has to say so. Open the page to see whether it is about the company itself or one of its group.' },
  'key-matters': { title: 'Where the auditor worked hardest', why: 'Every listed company’s report has these “key audit matters”. They are normal. They show which figures rest most on judgment.' },
  'auditor-change': { title: 'An auditor who left or changed', why: 'Auditors must change after some years, so most changes are routine. One who leaves early is a reason to ask why.' },
  controls: { title: 'Weak internal controls', why: 'Controls are the checks that stop mistakes and fraud. A “material weakness” means they did not work as they should.' },
  dues: { title: 'Taxes and dues paid late', why: 'Late payment of dues that nobody disputes can mean that cash is short.' },
  loans: { title: 'Loans or guarantees for group companies', why: 'Money lent to related companies can be hard to get back, and a guarantee means paying if they cannot. People check the size and the terms.' },
  fraud: { title: 'Fraud that was reported', why: 'Auditors must say whether fraud was found. Large banks report some cases in most years, so the size matters.' },
  defaults: { title: 'Missed loan repayments', why: 'A missed repayment to a lender is an early sign of trouble with cash.' },
  related: { title: 'Related-party deals to look at', why: 'Deals with owners, directors or group companies should be on the same terms as with anyone else.' },
  pledge: { title: 'Promoters’ shares pledged', why: 'If promoters borrow against their shares and the price falls, lenders can sell those shares.' },
  contingent: { title: 'Claims not in the accounts', why: 'These are claims the company may have to pay but has not counted as debt. Nearly every company has some. People compare them with yearly profit.' },
  tax: { title: 'Tax disputes', why: 'Tax cases can run for years. If the company loses, the amount has to be paid.' },
  restated: { title: 'Past figures changed', why: 'Older figures were changed after they were first published. A merger is a common reason. Comparisons with the old figures no longer hold.' },
  exceptional: { title: 'One-off items', why: 'A one-off gain or loss can make a year look better or worse than the normal business was.' },
  penalties: { title: 'Fines by regulators', why: 'The RBI, SEBI and stock exchanges fine companies that break their rules. Most fines are small beside the profit, so people read the reason. A company can have to list three years of them.' },
  resigned: { title: 'Directors or finance chief who resigned', why: 'People leave for many reasons. An early exit, or a reason given in the letter, is worth reading.' },
};
export interface WarningItem { id: WarningId; state: WarningState; /** Of LOOK: what makes it one. */ narrow: boolean; /** What it rests on. Empty when we found nothing. */ quotes: WarningQuote[]; /** Further places that are not shown. */ more: number; /** The same words already stand under these. They are shown once. */ see: WarningId[]; /** Where it was found: what the report says to the contrary, such as that its own opinion is clean. */ also: WarningQuote | null; /** The same check of the report of the year before. Null without one. */ before: { state: WarningState; quote: WarningQuote | null; /** Denied in the report of the year just before, by the same one who says it now. */ isNew: boolean } | null }
export interface WarningsView {
  document: { id: string; title: string; sourceUrl: string | null; periodEnd: string | null }; previous: WarningsView['document'] | null; audited: boolean; items: WarningItem[];
  /** Our accounting checks on the figures of this same report. NOT_READ: its figures have not been read yet. */
  figures: { state: 'NOT_READ' | 'READY'; basis: 'CONSOLIDATED' | 'STANDALONE' | null; flags: import('./company.ts').RedFlag[] };
}
