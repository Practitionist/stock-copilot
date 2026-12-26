import type { PageLines } from './lines.ts';

/** Who says what in the transcript of a call. The role comes from the document's own lists and the moderator's words. Never guessed. Pure. */
export type Role = 'management' | 'analyst' | 'moderator';
export interface Speaker { name: string; role: Role | null }

const HOST = /^(?:moderator|operator|coordinator)$/i;
const TITLE = /\b(?:mr|mrs|ms|dr|shri|smt|prof)\b\.?\s*/gi;
const LABEL = /^((?:(?:Mr|Mrs|Ms|Dr|Shri|Smt)\.?\s+)?\p{Lu}[\p{L}.'’-]*(?:\s+\p{Lu}[\p{L}.'’-]*){0,4})\s*:\s*(.*)$/u;
/** "Asha Rao - Chief Executive Officer:" gives the job beside the name, where there is no list. Only offices of a company count: an analyst has a firm there. */
const WITH_JOB = /^((?:(?:Mr|Mrs|Ms|Dr|Shri|Smt)\.?\s+)?\p{Lu}[\p{L}.'’-]*(?:\s+\p{Lu}[\p{L}.'’-]*){1,4})\s*[-–—,]\s*((?:(?:Group|Deputy|Executive|Joint)\s+)?(?:Chief\s+[\p{L} ]{3,30}\s+Officer|Managing\s+Director(?:\s+(?:&|and)\s+(?:CEO|Chief\s+Executive\s+Officer))?|Chair(?:man|person|woman)|CEO|CFO|COO))\s*:\s*(.*)$/u;
/** Says on its first lines that it is a call. Then fewer turns are enough: some publish a single page. */
const CALL = /\b(?:earnings|results|conference|investor)\s+(?:conference\s+)?call\b|\bcall\s+transcript\b/i;
const plain = (s: string) => s.replace(TITLE, '').replace(/[.'’]/g, '').replace(/\s+/g, ' ').trim().toUpperCase();
const readable = (s: string) => s.toLowerCase().replace(/(?:^|[\s(/-])\p{L}/gu, (c) => c.toUpperCase()).replace(/\b(And|Of|The|For|To|In)\b/g, (w) => w.toLowerCase());

/** The lists of people on the first pages: whose name stands under "management", and whose under "analysts". */
function lists(pages: readonly PageLines[]): Record<'management' | 'analyst', string> {
  const found = { management: '', analyst: '' };
  let now: keyof typeof found | null = null;
  for (const line of pages.slice(0, 5).flatMap((p) => p.lines)) {
    // The call has begun, so the lists are over.
    if (/^(?:moderator|operator)\s*:?.{60}/i.test(line) || HOST.test(line)) break;
    // Some print their headings with a space between all letters.
    const text = /^(?:\S ){6}/.test(line) ? line.replace(/(\S) (?=\S(?: |$))/g, '$1') : line;
    if (/^(?:management(?:\s*:|\s*$|\s+team\s*:?$)|(?:corporate|company) participants\b|participants from the company\b)/i.test(text)) now = 'management';
    else if (/^(?:analysts?(?:\s*:|\s*$)|(?:conference call|other) participants\b)/i.test(text)) now = 'analyst';
    // The moderator of the list is a broker, and the moderator of the call starts it.
    else if (/^(?:moderators?|operator|hosted by|call host)\b/i.test(text)) now = null;
    if (now) found[now] += ` ${plain(text)}`;
  }
  return found;
}
/** "MR. RAVI MENON – CHIEF FINANCIAL OFFICER – EXAMPLE LIMITED" */
function jobOf(name: string, list: string): string | null {
  const after = list.slice(list.indexOf(plain(name)) + plain(name).length);
  const job = /^\s*[–—,-]\s*([A-Z&,/\s]{4,90}?)\s*(?:[–—-]|$)/.exec(after)?.[1].trim();
  return job && !/LIMITED$|LTD$/.test(job) ? readable(job) : null;
}

export interface Speech { page: number; line: string; section: string | null }
/** Every line with the person who says it, or null when this is not the transcript of a conversation. */
export function speeches(pages: readonly PageLines[]): Speech[] | null {
  const people = lists(pages);
  pages = pages.map((p) => ({ ...p, lines: p.lines.map((line) => { const m = WITH_JOB.exec(line); if (!m) return line; if (!people.management.includes(plain(m[1]))) people.management += ` ${plain(m[1])} – ${plain(m[2])} –`; return `${m[1]}: ${m[3]}`; }) }));
  const isCall = pages[0]?.lines.slice(0, 12).some((l) => CALL.test(l)) ?? false;
  const listed = (name: string) => plain(name).includes(' ') && (people.management.includes(plain(name)) || people.analyst.includes(plain(name)));
  const all = pages.flatMap((p) => p.lines.map((line) => ({ page: p.page, line })));
  const counts = new Map<string, number>();
  for (const { line } of all) { const m = LABEL.exec(line); if (m) counts.set(plain(m[1]), (counts.get(plain(m[1])) ?? 0) + 1); }
  // "The next question is from the line of Karan Vora from Sample Capital."
  const introduced = plain(all.map((x) => x.line).join(' ')), asks = (name: string) => plain(name).includes(' ') && ['LINE OF', 'QUESTION FROM', 'QUESTION IS FROM', 'QUESTION COMES FROM'].some((w) => introduced.includes(`${w} ${plain(name)}`));
  // "Note:" stands before a line as well, so a name counts when it is listed, introduced or comes back.
  const isPerson = (name: string) => HOST.test(name) || listed(name) || asks(name) || (plain(name).includes(' ') && (counts.get(plain(name)) ?? 0) >= 2);
  const cover = pages[0]?.page;
  const start = ({ page, line }: { page: number; line: string }): { name: string; rest: string } | null => {
    const m = LABEL.exec(line);
    if (m && isPerson(m[1]) && !(page === cover && !HOST.test(m[1]) && all.length > 40)) return { name: m[1], rest: m[2] };
    return page !== cover && (HOST.test(line) || (line.length <= 40 && listed(line) && /^\p{Lu}/u.test(line))) ? { name: line, rest: '' } : null;
  };
  const starts = all.map(start), names = new Set(starts.flatMap((s) => (s ? [plain(s.name)] : [])));
  // A long report repeats its headings too. Only a conversation has someone who leads it, and changes speaker on nearly every page.
  if (starts.filter(Boolean).length < Math.max(isCall ? 4 : 6, pages.length * 0.7) || names.size < 3 || !starts.some((s) => s && HOST.test(s.name))) return null;

  const roleOf = (name: string): Role | null => (HOST.test(name) ? 'moderator' : people.management.includes(plain(name)) ? 'management' : people.analyst.includes(plain(name)) || asks(name) || /^(?:analyst|participant)\b/i.test(name) ? 'analyst' : null);
  const label = (written: string): string => {
    const name = written.replace(TITLE, '').trim(), role = roleOf(written);
    if (role === 'moderator') return 'Moderator';
    const job = role === 'management' ? jobOf(name, people.management) : null;
    return `${name === name.toUpperCase() ? readable(name) : name}${job ? `, ${job}` : ''}${role ? ` (${role})` : ' (role not stated)'}`.slice(0, 200);
  };
  const labels = new Map<string, string>();
  let section: string | null = null;
  return all.flatMap(({ page, line }, i): Speech[] => {
    const s = starts[i];
    if (!s) return [{ page, line, section }];
    if (!labels.has(plain(s.name))) labels.set(plain(s.name), label(s.name));
    section = labels.get(plain(s.name))!;
    return s.rest ? [{ page, line: s.rest, section }] : [];
  });
}

/** Reads back what `speeches` wrote. Null for a heading that names no speaker. */
export function speakerOf(section: string | null | undefined): Speaker | null {
  if (section === 'Moderator') return { name: 'Moderator', role: 'moderator' };
  const m = /^([^,(]{2,80}?)(?:, [^()]*)? \((management|analyst|role not stated)\)$/.exec(section ?? '');
  return m ? { name: m[1], role: m[2] === 'role not stated' ? null : (m[2] as Role) } : null;
}
