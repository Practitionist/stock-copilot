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

/** Longest question the box of the front page takes. */
export const QUESTION_MAX = 300;
