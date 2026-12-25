/** Not split after "Rs.", "Dr." and the like. */
export const sentencesOf = (text: string) => text.replace(/\n(?!\s*\n)/g, ' ').split(/(?<!\b(?:rs|vs|ltd|no|inc|co|st|dr|mr))[.!?](?=\s|$)|\n+/i).map((s) => s.trim()).filter(Boolean);
