/** The three questions of the front page, India first. The answers are made by the same code as a signed-in person's board. */
export const DEMO_QUESTIONS = [
  { id: 'compare', question: 'Compare Infosys and Wipro' },
  { id: 'bank', question: 'How have HDFC Bank’s bad loans changed?' },
  { id: 'whatif', question: 'What if Infosys’s margins fall to 18%?' },
] as const;

/** Changes made by typing, each tried on the same board. */
export const TALK = { question: 'Compare the sales growth of Infosys and Wipro', orders: ['Add Apple', 'Show five years', 'Turn the first chart into bars'] } as const;
export const FLOW_QUESTION = 'Where does the money go at Wipro?';
export const WHAT_IF_QUESTION = 'What if Wipro grows 8% a year?';

/** Longest question carried through sign-up. It travels in the address, so it stays short. */
export const QUESTION_MAX = 300;

/** Where a question typed by a visitor goes. Someone new signs up first, and the question waits for them. */
export function startPath(raw: string | null, signedIn: boolean): string {
  const question = (raw ?? '').replace(/\s+/g, ' ').trim().slice(0, QUESTION_MAX);
  if (!question) return signedIn ? '/ask' : '/signup';
  const ask = `/ask?q=${encodeURIComponent(question)}`;
  return signedIn ? ask : `/signup?callbackUrl=${encodeURIComponent(ask)}`;
}
/** The question in an address made by `startPath`, or null. */
export function carriedQuestion(path: string | null): string | null {
  if (!path?.startsWith('/ask?')) return null;
  return new URLSearchParams(path.slice('/ask?'.length)).get('q')?.trim().slice(0, QUESTION_MAX) || null;
}
