/**
 * Hindi in one spelling. People type "lagaoon", "lagaaun", "lagau" and "लगाऊं" for one word, so every rule about Hindi reads
 * this form: Devanagari in Latin letters, long vowels short, the last "n" of "karein" kept.
 */
const CONSONANT: Record<string, string> = { क: 'k', ख: 'kh', ग: 'g', घ: 'gh', ङ: 'n', च: 'ch', छ: 'chh', ज: 'j', झ: 'jh', ञ: 'n', ट: 't', ठ: 'th', ड: 'd', ढ: 'dh', ण: 'n', त: 't', थ: 'th', द: 'd', ध: 'dh', न: 'n', प: 'p', फ: 'f', ब: 'b', भ: 'bh', म: 'm', य: 'y', र: 'r', ल: 'l', व: 'v', श: 'sh', ष: 'sh', स: 's', ह: 'h', ळ: 'l' };
const VOWEL: Record<string, string> = { अ: 'a', आ: 'a', इ: 'i', ई: 'i', उ: 'u', ऊ: 'u', ऋ: 'ri', ए: 'e', ऐ: 'ai', ओ: 'o', औ: 'au', ऑ: 'o', ऍ: 'e' };
const SIGN: Record<string, string> = { 'ा': 'a', 'ि': 'i', 'ी': 'i', 'ु': 'u', 'ू': 'u', 'ृ': 'ri', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ॉ': 'o', 'ॅ': 'e' };
/** `@` is the short "a" that is not written. It is silent at the end of a word and in "kar(a)na". */
function latin(word: string): string {
  let out = '';
  const letters = [...word.normalize('NFD').replace(/\u093C/g, '')];
  letters.forEach((c, i) => {
    if (c in CONSONANT) { const next = letters[i + 1]; out += CONSONANT[c] + (next !== undefined && (next in SIGN || next === '्') ? '' : '@'); }
    else if (c in SIGN) out += SIGN[c];
    else if (c in VOWEL) out += VOWEL[c];
    else if (c === 'ं' || c === 'ँ') out += 'n';
    else if (c !== '्' && c !== 'ः') out += c;
  });
  return out.replace(/@$/, '').replace(/([aeiou@][^aeiou@]+)@(?=[^aeiou@]+[aeiou])/g, '$1').replace(/@/g, 'a');
}
export function oneSpelling(text: string): string {
  return text.replace(/[\u0900-\u097F]+/g, latin).toLowerCase()
    .replace(/oo/g, 'u').replace(/ee/g, 'i').replace(/([aeiou])\1+/g, '$1').replace(/(?:c+h+)+/g, 'ch').replace(/([bdgjklmnpt])\1(?=[aeiou]\b)/g, '$1').replace(/ein\b/g, 'en').replace(/\bkh?a?rid/g, 'kharid').replace(/\b(?:sheyar|sheyr|sheyars|shear|shayar)\b/g, 'share').replace(/\bstok\b/g, 'stock')
    .replace(/\b(?:chah?i(?:ye|e|y|a|yeh)?|chaiy?e|chahiyen|chaye)\b/g, 'chahie').replace(/\b(?:mein|mai|me|men|main)\b/g, 'me').replace(/\b(?:thik|thek|teek|tik)\b/g, 'thik').replace(/\b(?:acha|ach[ae]|achha|achhe|achhi|achi)\b/g, 'acha').replace(/\bkr/g, 'kar').replace(/\bbehatar\b/g, 'behtar').replace(/\bliy?e\b/g, 'lie');
}
