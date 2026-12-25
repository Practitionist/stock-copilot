import { EMPTY, GRAMMAR, METRIC_WORDS } from './topics.ts';

/*
 * "HDFC Life" is not HDFC Bank, and "Tata Motors" is not Tata Steel. Many Indian companies share the first word of their name
 * with others of the same family, so a family name with another name word beside it is a company of its own. When that
 * company is not in our list it must be called missing, never answered with a sister company.
 */
const set = (words: string) => new Set(words.split(' '));
/** Family names. Some are what people call one company of ours, others name none by themselves. */
const FAMILIES = set('tata bajaj adani reliance hdfc icici mahindra birla kotak godrej jsw jindal tvs hero sbi axis lic max piramal murugappa vedanta shriram torrent wipro sun');
/** Seldom said of a part of a company. */
const NAMES_ONE = set('motors motor moters motar elxsi lombard amc prudential finserv lifespaces ergo jio infotech wilmar credila allianz agrovet ultratech teleservices tele metaliks holidays logistics securities life green ports transmission petroleum naval communications communication electricals technologies chemicals consultancy tv');
/** Also the name of a business within one: "Reliance retail", but not "HDFC housing loans". */
const NAMES_OR_PART = set('power energy solar housing auto retail infra infrastructure capital consumer general insurance pharma cement cements foods hotels telecom properties realty gas chemical steel tech finance investment industries holdings enterprises total mutual');
const PART = /^(?:loans?|books?|business|segment|division|vertical|lending|advances|customers?|costs?|prices?|deposits?|borrowers|cards?|portfolio|bills?|use|consumption|expenses?)$/i;
/** Beside the name of a company, and never part of one. */
const BESIDE = set('dividend dividends bonus buyback merger demerger results ceo cfo md chairman ipo group ltd limited branch branches employees staff stock share price news update history management promoter promoters loan loans deposit deposits asset assets quality credit cost costs board chart table latest total ho hua hui hue gaya gayi raha rahi rahe tha thi the toh to bhi aur ya par pe se ne na nahi kab kahan kaun batao dikhao do karo wala wale wali walo sab sabse zyada kam companies company vs versus q1 q2 q3 q4 fy h1 h2 saal sal pichle pichla pichhle pehle pahle agle agla is iss us uss iska iski iske uska uski uske inka inki inke unka unki unke kiska kiski kiske sabka sabki dono donon apna apni mera meri hamara aapka company’s bank banks isme usme same other others both quarter quarters month months mahine aaj abhi phir fir kyun kyon kaise hota hoti hote please show tell explain compare what which how why when then now');
const BEFORE = set('tech aditya');

const IN_HINDI: readonly [RegExp, string][] = ([
  ['टाटा', 'Tata'], ['बजाज', 'Bajaj'], ['अ(?:डा|दा)नी', 'Adani'], ['रिला(?:यं|यन)स', 'Reliance'], ['एच\\s?डी\\s?एफ\\s?सी', 'HDFC'], ['आई\\s?सी\\s?आई\\s?सी\\s?आई', 'ICICI'], ['महि(?:ं|न्)द्रा', 'Mahindra'], ['बिड़?ला', 'Birla'], ['कोटक', 'Kotak'], ['एक्सिस', 'Axis'], ['इ(?:ं|न्)फोसिस', 'Infosys'], ['विप्रो', 'Wipro'],
  ['बैंक', 'Bank'], ['मो(?:टर्स|टर)', 'Motors'], ['पा[वॉ]र', 'Power'], ['लाइफ', 'Life'], ['स्टील', 'Steel'], ['फाइ?ने(?:ंस|न्स)', 'Finance'], ['फिनसर्व', 'Finserv'], ['ऑटो', 'Auto'], ['ग्रीन', 'Green'], ['पोर्ट्स?', 'Ports'], ['जियो', 'Jio'], ['लोम्बार्ड', 'Lombard'], ['टेक', 'Tech'], ['रिटेल', 'Retail'], ['इंडस्ट्रीज़?', 'Industries'], ['एंटरप्राइज(?:ेज|ेस)?', 'Enterprises'],
] as const).map(([hindi, name]) => [new RegExp(`(?<![\\u0900-\\u097F])${hindi}(?![\\u0900-\\u097F])`, 'g'), name]);
/** The names people write in Hindi letters, in the letters our list uses. */
export const namesInLatin = (text: string): string => (/[\u0900-\u097F]/.test(text) ? IN_HINDI.reduce((t, [p, name]) => t.replace(p, name), text) : text);

const ofMeasure = (word: string, next: string | undefined) => Object.values(METRIC_WORDS).some((p) => p.test(word) || (next !== undefined && p.test(`${word} ${next}`) && !p.test(next)));
const isKnownWord = (word: string, next?: string) => { const w = word.toLowerCase(); return GRAMMAR.has(w) || EMPTY.has(w) || BESIDE.has(w) || /\d/.test(w) || ofMeasure(word, next); };
const isCapital = (word: string) => /^\p{Lu}/u.test(word);
const OWNS = /^(?:ka|ki|ke|’s|'s)$/i;

export interface Found { /** How the words name our company: all of its name or its symbol, or only the start of it. */ whole: boolean }
/**
 * How many words after a name, and before it, make it the name of another company. `tokens` is one part of a question.
 * `found` is null for a family name that means no company of ours by itself.
 */
export function anotherName(tokens: readonly string[], at: number, size: number, found: Found | null, /** Capital letters tell something: not all words have one. */ capitals: boolean): { before: number; after: number } | null {
  const isName = (i: number, first: boolean): boolean => {
    const word = tokens[i], next = tokens[i + 1];
    if (!word) return false;
    const w = word.toLowerCase();
    if (NAMES_ONE.has(w)) return true;
    if (NAMES_OR_PART.has(w) && !ofMeasure(word, next) && !(next && PART.test(next))) return !found?.whole || (capitals && isCapital(word));
    if (found?.whole || isKnownWord(word, next)) return false;
    // Only within a family: "Dr Reddys Revlimid sales" asks about a product.
    if (capitals && isCapital(word) && word.length > 2 && isFamily(tokens[at])) return true;
    // "tata elxsi ka profit": the family alone is no company, so the word that owns the profit is part of the name.
    return !found && first && word.length > 2 && (next === undefined ? false : OWNS.test(next) || ofMeasure(next, tokens[i + 2]));
  };
  let after = 0;
  while (after < 3 && isName(at + size + after, after === 0)) after += 1;
  const before = !found?.whole && BEFORE.has(tokens[at - 1]?.toLowerCase() ?? '') ? 1 : 0;
  return after || before ? { before, after } : null;
}
export const isFamily = (word: string): boolean => FAMILIES.has(word.toLowerCase());
/** Without a look at our list: whether a line may name another company of a family. */
export const mayNameAnother = (text: string): boolean => text.split(/[^\p{L}\p{N}&]+/u).some(isFamily);

/** Words that may be the name of a company we do not know: they own something, or begin with a capital. Only a hint for the model. */
export function strangers(question: string): string[] {
  const tokens = question.replace(/['’]s\b/g, ' ’s').split(/[^\p{L}\p{N}’&]+/u).filter(Boolean), capitals = tokens.some((t) => /^\p{Ll}/u.test(t));
  return [...new Set(tokens.filter((t, i) => t.length > 2 && !isKnownWord(t, tokens[i + 1]) && ((capitals && isCapital(t)) || (tokens[i + 1] !== undefined && OWNS.test(tokens[i + 1])))))].slice(0, 3);
}
