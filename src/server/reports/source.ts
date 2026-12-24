/** Figures from a person's own report name it in their source: "your-report:<document id>". So they can be found, hidden and removed. */
const SOURCE = /^your-report:([\w,-]+)/;
export const reportSource = (filingIds: readonly string[]): string => `your-report:${[...new Set(filingIds)].sort().join(',')}`;
/** The documents behind a figure. Empty for every other source. */
export const reportsBehind = (source: string): string[] => source.split(' + ').flatMap((s) => SOURCE.exec(s)?.[1].split(',') ?? []);
