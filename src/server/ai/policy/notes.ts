import { SCENARIO_NOTE } from '../../../contracts/scenario.ts';

/** Sentences added when a question asked for advice. Kept apart from the gate so that screens can recognise them. */
export const REFRAME_NOTE = 'We don’t tell you whether to buy, sell or hold. This is the evidence on both sides, so you can decide.';
/** Without AI nobody weighs the evidence, so no sides are promised. */
export const FACTS_REFRAME_NOTE = 'We don’t tell you whether to buy, sell or hold. These are the latest figures, sorted only by whether each went up or down. Up is not always good and down is not always bad.';
export const NO_ADVICE_NOTE = 'We don’t tell you whether to buy, sell or hold.';
/** Said by code beside a what-if, so that no model has to. */
export const WHAT_IF_NOTE = `${SCENARIO_NOTE} Everything you did not change carries on as in the last accounts. You can change any of it on the board.`;
export const LENDER_NOTE = 'Deposits are money that customers keep with the bank. They are not its debt. Borrowings are.';
/** Opens the note beside an answer about a person's own document that also uses figures of ours. Which ones follows. */
export const ACCOUNTS_NOTE = 'From the accounts we hold, not from your document: ';
/** Added to an answer when a document it used is deleted. */
export const DELETED_NOTE = 'A document used for this answer was deleted. Everything that rested on it has been removed.';
/** Notes of our own that go beside an answer. They say nothing about what is missing. */
/** "Not like for like: ..." and "Check this: ...", also after the name of a company (finance/comparable.ts). */
const CAUTION = /^(?:[^:]{1,80}: )?(?:not like for like|check this): /i;
export const isSideNote = (text: string): boolean => text === WHAT_IF_NOTE || text === LENDER_NOTE || text === DELETED_NOTE || text.startsWith(ACCOUNTS_NOTE) || /^(?:Net interest margin here is|Compared here: |(?:Some banks also quote|The bank also quotes) a net interest margin|[^:]+: figures from its results announcement|[^:]+, net interest margin: )/.test(text) || CAUTION.test(text);
export const isReframeNote = (text: string): boolean => text === REFRAME_NOTE || text === FACTS_REFRAME_NOTE || text === NO_ADVICE_NOTE;
