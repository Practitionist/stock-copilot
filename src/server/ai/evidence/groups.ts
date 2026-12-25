import { PRIVATE_SECTOR_BANKS } from '../../market/small-list.ts';

/** A list of companies that people name as a whole. The members come from our own list and are never guessed by a model. */
export interface CompanyGroup { id: 'private-banks'; /** Follows a number: "seven private sector banks". */ name: string; members: readonly string[] }
export const PRIVATE_BANKS: CompanyGroup = { id: 'private-banks', name: 'private sector banks', members: PRIVATE_SECTOR_BANKS };

const PRIVATE = '(?:private|pvt\\.?)(?:[\\s-]+sector)?';
/** Several of them, or one to be picked from all: "which private bank". */
const NAMED = [
  new RegExp(`\\b${PRIVATE}\\s+(?:indian\\s+)?(?:banks|lenders|peers|bank\\s+(?:peers|stocks?|shares?)|bankon)\\b`, 'i'),
  new RegExp(`\\b(?:which|what|best|highest|lowest|all|every|each|other|another|any|kaun\\s*sa|konsa|kaunsi|sabse|sabhi|saare|baaki|baki|dusre)\\b[^.?!]{0,40}\\b${PRIVATE}\\s+(?:bank|lender)\\b`, 'i'),
];
/** Only beside a company, which says whose they are. */
const PEERS = /\b(?:peers?|peer\s+(?:group|banks?)|rivals?|competitors?|competition|(?:other|similar|rest\s+of\s+the)\s+banks|(?:baaki|baki|dusre|doosre|sabhi|saare)\s+banks?)\b/i;
/** Another group is named, so "other banks" is not about ours. */
const OTHER_GROUP = /\b(?:public\s+sector|psu|government|govt|sarkari|small\s+finance|foreign|co-?operative|american|us)(?:[\s-]+(?:owned|run|sector))?\s+(?:banks?|lenders?|peers?|rivals?|competitors?)\b/i;

/** The group a question speaks of. `about` are the companies it names, or those of the conversation. */
export function groupIn(question: string, about: readonly { id: string }[]): CompanyGroup | null {
  if (NAMED.some((p) => p.test(question))) return PRIVATE_BANKS;
  return PEERS.test(question) && !OTHER_GROUP.test(question) && about.length > 0 && about.every((c) => PRIVATE_BANKS.members.includes(c.id)) ? PRIVATE_BANKS : null;
}
