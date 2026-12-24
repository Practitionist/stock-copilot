/** Prisma passes `contains`, `startsWith` and case-insensitive `equals` to LIKE unescaped, so % and _ in typed text act as wildcards. */
export const likeEscape = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`);
