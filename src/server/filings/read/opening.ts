import { sanitiseDocument, REMOVED_MARK } from '../../ai/evidence/untrusted.ts';
import { pieces } from '../../ai/evidence/sentences.ts';
import { findAdvisoryLanguage } from '../../ai/validation/grounding.ts';
import type { DocumentType, Opening } from '../../../contracts/document.ts';
import { speakerOf } from './speakers.ts';

/** What a person sees when they open a document: a few of its own sentences, chosen by rules, and questions it can answer. No AI writes any of it. Pure. */
interface Part { page: number | null; section: string | null; text: string }

const TOPICS: { about: string; find: RegExp }[] = [
  { about: 'What they expect', find: /\b(?:(?:our|the|revenue|margin)\s+guidance|guidance\s+(?:for|of|is|to|remains)|we\s+(?:are\s+)?(?:now\s+)?(?:expect|aim|target|guide|guiding)|(?:is|are)\s+expected\s+to|expects\s+to|we\s+(?:will|plan\s+to)\s[^.]*\bby\s+(?:the\s+end|march|20\d\d|fy))\b/i },
  { about: 'Margins', find: /\bmargins?\b/i },
  { about: 'Bad loans', find: /\bnon-performing|\bNPAs?\b|\bcredit\s+costs?\b|\bslippages?\b/i },
  { about: 'Sales', find: /\b(?:revenues?|net\s+sales|sales|turnover|net\s+interest\s+income)\b/i },
  { about: 'Profit', find: /\b(?:net\s+(?:profit|income)|profit\s+after\s+tax|PAT|EBITDA|earnings\s+per\s+share)\b/i },
  { about: 'Orders and demand', find: /\b(?:order\s+book|orders|bookings|deal\s+wins?|pipeline|demand)\b/i },
  { about: 'Debt and cash', find: /\b(?:net\s+debt|borrowings?|cash\s+flows?|capex|capital\s+expenditure|dividend|deposits)\b/i },
];
const MOST = 5;
const FIGURE = /(?:₹|\$|\bRs\.?)\s?\d|\d(?:[\d,.]*\d)?\s?(?:%|crores?|lakhs?|million|billion|bps)/gi;
const NOISE = /\bconsists?\s+of\b|forward-looking|safe harbou?r|subject to|risks and uncertainties|see note|refer to|for the convenience|constant currency.*(?:defined|product)|\bthank you\b|disclaimer|non-gaap/i;
const VALUE = String.raw`(?:(?:₹|US\$|\$|Rs\.?|INR|USD)\s?)?\d[\d,]*(?:\.\d+)?\+?\s?(?:%|x\b|bps\b|(?:lakh\s+)?crores?\b|cr\b|lakhs?\b|millions?\b|mn\b|billions?\b|bn\b|[MB]\b)?`;
/** "Operating margin of 14.2%", "Revenue of ₹412 crore, up 9% on the year", "Farms 61% of revenue": a name, its figure, and at most how it moved. */
const PAIR = new RegExp(String.raw`^(?:[•■▪●○◦‣✓➢–-]\s*|\*\s+)?\p{Lu}[\p{L}&/' -]{3,60}?(?:\s*[:–-]\s*|\s+(?:of|was|were|is|at|stood at|was at)\s+(?:about\s+)?|\s+)${VALUE}(?:\s*,?\s+(?:up|down|an increase of|a growth of|increase of|decrease of|growth of|against)\s+(?:by\s+)?${VALUE}(?:\s+[\p{L}-]+){0,5}|(?:\s+(?:of|on|as of|in|for)(?:\s+[\p{L}\d-]+){1,5}))?\.?$`, 'u');
const UNIT = /[₹$%]|\b(?:crores?|cr|lakhs?|million|mn|billion|bn|bps|INR|USD|Rs)\b|\d[MB]\b/i;
/** A clean line of a slide. Rows of a chart, two labels run together and footnotes are none. */
export const isSlideLine = (s: string) => s.length >= 12 && s.length <= 160 && UNIT.test(s) && !/\)\d|\d\)\p{L}/u.test(s) && !/\b(?:of|to|by|and|the|at|in|with|for|from)$/i.test(s) && PAIR.test(s);
/** A sentence that can stand by itself: not a footnote, not half a quotation, and not one that points back. */
const standsAlone = (s: string) => /^["“]?\p{Lu}/u.test(s) && !/^["“]?(?:This|That|These|Those|It|Such)\b/.test(s) && (s.match(/["“”]/g)?.length ?? 0) % 2 === 0 && !/labou?r codes?|illustrative|\bnote\s*:/i.test(s) && (s.match(/\b(?:QoQ|YoY)\b/g)?.length ?? 0) <= 2;

export function openingOf(type: DocumentType, parts: readonly Part[]): Opening {
  // A year's report speaks of dozens of parts of a business, and rules cannot tell the profit of one from that of the whole. So it gets questions only.
  if (type === 'ANNUAL_REPORT') return { v: 3, points: [], questions: questionsFor(type, parts) };
  const talk = type === 'TRANSCRIPT', slides = type === 'PRESENTATION';
  const all = parts.flatMap((part, order) => {
    const who = speakerOf(part.section);
    if (talk && who?.role !== 'management') return [];
    return pieces(sanitiseDocument(part.text).text).flatMap(({ text, row }) => {
      const whole = text.length >= 45 && text.length <= 330 && /[.!?]["”’)]*$/.test(text), figures = text.match(FIGURE)?.length ?? 0;
      if (row || !((whole && (!slides || standsAlone(text))) || (slides && figures && isSlideLine(text))) || text.includes(REMOVED_MARK) || NOISE.test(text) || /\?["”’)]*$/.test(text) || findAdvisoryLanguage(text).length) return [];
      return [{ text, figures, page: part.page, who: who?.name ?? null, order: order / parts.length }];
    });
  });
  const points: Opening['points'] = [];
  for (const { about, find } of TOPICS) {
    if (points.length === MOST) break;
    // A figure first, then near the subject, then early in the document, where the main things stand.
    const score = (c: (typeof all)[number]) => (c.figures ? 3 : about === 'What they expect' ? 0 : -9) + Math.min(c.figures, 3) * 0.3 + (find.exec(c.text)!.index < 40 ? 1.4 : find.exec(c.text)!.index < 90 ? 1 : 0) - c.order * 2 - (c.text.length > 240 ? 0.7 : 0);
    const best = all.filter((c) => find.test(c.text) && !points.some((p) => p.quote === c.text)).map((c) => ({ c, s: score(c) })).filter((x) => x.s > -3).sort((a, b) => b.s - a.s)[0]?.c;
    if (best) points.push({ about, quote: best.text, page: best.page, who: best.who });
  }
  return { v: 3, points: points.sort((a, b) => ORDER.indexOf(a.about) - ORDER.indexOf(b.about)), questions: questionsFor(type, parts) };
}
/** As a reader wants them: what happened, then what they expect. */
const ORDER = ['Sales', 'Margins', 'Profit', 'Bad loans', 'Orders and demand', 'Debt and cash', 'What they expect'];

function questionsFor(type: DocumentType, parts: readonly Part[]): string[] {
  const has = (p: RegExp, role?: string) => parts.some((x) => p.test(x.text) && (!role || speakerOf(x.section)?.role === role));
  const they = type === 'TRANSCRIPT' ? 'did management say' : 'does it say';
  return [
    ...(has(/\bmargins?\b/i) ? [`What ${they} about margins?`] : []),
    ...(has(/\bnon-performing|\bNPAs?\b/i) ? [`What ${they} about bad loans?`] : []),
    ...(has(TOPICS[0].find) ? [`What ${they} about the time ahead?`] : []),
    ...(type === 'TRANSCRIPT' && has(/./, 'analyst') ? ['What did analysts ask about?'] : []),
    ...(type === 'ANNUAL_REPORT' ? ['Any warnings in this report?', 'What are the main risks it names?', 'What does it say about the auditor?'] : []),
    ...(has(/\b(?:demand|order\s+book|bookings)\b/i) ? [`What ${they} about demand and orders?`] : []),
    ...(has(/\b(?:revenues?|sales|net\s+interest\s+income)\b/i) ? [`How did sales change, and why?`] : []),
    ...(has(/\b(?:net\s+debt|borrowings?)\b/i) ? [`What ${they} about debt?`] : []),
  ].slice(0, 4);
}
