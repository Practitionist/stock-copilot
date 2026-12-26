/** Written by our code when the model's own reason does not pass. They say nothing about what is in the document. */
export const PLAIN = { HOLDS: 'The filing agrees with this reason. See the quote.', WEAKENING: 'The filing gives a reason to doubt this. See the quote.', BROKEN: 'The filing says the opposite of this. See the quote.' } as const;
export const CODE_VERDICTS: ReadonlySet<string> = new Set(Object.values(PLAIN));
