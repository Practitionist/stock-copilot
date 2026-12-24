/** Sentences added when a question asked for advice. Kept apart from the gate so that screens can recognise them. */
export const REFRAME_NOTE = 'We don’t tell you whether to buy, sell or hold. This is the evidence on both sides, so you can decide.';
/** Without AI nobody weighs the evidence, so no sides are promised. */
export const FACTS_REFRAME_NOTE = 'We don’t tell you whether to buy, sell or hold. These are the latest figures, sorted only by whether each went up or down. Up is not always good and down is not always bad.';
export const NO_ADVICE_NOTE = 'We don’t tell you whether to buy, sell or hold.';
export const isReframeNote = (text: string): boolean => text === REFRAME_NOTE || text === FACTS_REFRAME_NOTE || text === NO_ADVICE_NOTE;
