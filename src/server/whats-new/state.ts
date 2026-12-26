import { z } from 'zod';

/**
 * What a visit showed about one company, so that the next one shows only what came after. Dates, names of rules and ids:
 * no figures, and of a document only a fingerprint that says nothing by itself. It travels to the page and back, because
 * only the browser knows that the page was really shown.
 */
const id = z.string().max(80);
export const stateSchema = z.strictObject({
  /** The newest year of each measure. */ years: z.record(z.string().max(40), z.iso.date()),
  /** Accounting checks that were raised, by rule, with their titles. */ checks: z.record(id, z.string().max(160)),
  /** Reasons that did not hold. */ broken: z.array(id).max(200),
  /** Fingerprints of what was said and later reported. */ said: z.array(id).max(200),
  /** When the newest filing was filed. */ filed: z.iso.date().nullable(),
  /** The year of a report that is filed and that we have not read. */ unread: z.iso.date().nullable(),
});
export type State = z.infer<typeof stateSchema>;
export const seenSchema = z.strictObject({ companies: z.array(z.strictObject({ id: z.string().max(40), state: stateSchema })).max(200) });
