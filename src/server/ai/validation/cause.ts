import { quotationsIn } from './answer.ts';
import { stem } from './claims.ts';
import { sentencesOf } from './sentences.ts';

/**
 * "The impact of MSI" must not become "the impact of an acquisition", also when the passage speaks of acquisitions elsewhere.
 * Each cause that an answer names outside quotation marks has to stand in one sentence of a cited passage, word by word.
 * Words that are the same but for their ending count. Synonyms do not. Pure.
 */
const CUE = /\b(?:because(?:\s+of)?|due\s+to|driven\s+by|owing\s+to|thanks\s+to|as\s+a\s+result\s+of|on\s+account\s+of|caused\s+by|led\s+by|helped\s+by|hurt\s+by|hit\s+by|supported\s+by|came\s+from|comes\s+from|stemm?(?:ed|s)\s+from|attribut\w+\s+(?:\w+\s+){0,6}?to|(?=(?:the\s+)?(?:\w+\s+)?impact\s+of\b)|reasons?\b[^:.;"]{0,80}?(?::|\b(?:as|was|were|is|are)\b))\s*/gi;
/** Grammar, and words that say how something moved or when. They name no cause. */
const PLAIN = new Set('the a an and or of in on to for from by with at as its their our his her this that these those it they which who was were is are be been being has have had having also partly mainly largely now then still some more most other such new said says saying named gave given cause causes caused reason reasons first second third two three four several coming comes came come moving moved move going into during quarter quarters year years period company companies offset higher lower increase increased increases increasing decrease decreased fall fell rise rose rising drop dropped decline declined growth grew margin margins'.split(' '));
const words = (s: string) => (s.toLowerCase().match(/[\p{L}][\p{L}'’-]*/gu) ?? []).flatMap((w) => w.split('-')).filter((w) => w.length > 1 && !PLAIN.has(w));
const same = (a: string, b: string) => { const [x, y] = [stem(a), stem(b)], n = Math.min(x.length, y.length); return x === y || (n >= 5 && x.slice(0, n) === y.slice(0, n)); };

export function findCauseProblems(text: string, passages: readonly string[], names: Iterable<string>): string[] {
  const said = passages.flatMap(sentencesOf).map((s) => s.toLowerCase().match(/[\p{L}][\p{L}'’-]*/gu)?.flatMap((w) => w.split('-')) ?? []);
  const own = [...names].flatMap(words);
  return [...new Set(sentencesOf(text).flatMap((sentence) => {
    // What is quoted is checked letter by letter elsewhere.
    let rest = sentence.replace(/[“”„″]/g, '"');
    for (const q of quotationsIn(rest)) rest = rest.replace(`"${q}"`, ' " ');
    return [...rest.matchAll(CUE)].flatMap((m) => rest.slice(m.index + m[0].length).split(/[,;:"]|\s(?:and|but|while|plus|which|so|partly|partially)\s/i)
      .map(words).filter((item) => item.length && !item.every((w) => own.some((n) => same(w, n))))
      .filter((item) => !said.some((s) => item.every((w) => own.some((n) => same(w, n)) || s.some((x) => same(w, x)))))
      .map((item) => `gives "${item.join(' ')}" as a cause, and no sentence of the cited passage says that. Use the speaker's own words`));
  }))].slice(0, 3);
}
