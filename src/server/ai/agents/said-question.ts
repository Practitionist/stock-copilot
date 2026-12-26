/** A question whether what was promised came about. Pure, so that each way of asking is a fast test. */
const PROMISE = /\b(?:guidance|guided|targets?|promis\w*|commit\w*|forecasts?|outlook|said|say|told|expected)\b/i;
const FOLLOWED = /\b(?:meet|met|achiev\w*|deliver\w*|hit|kept|keep|live\w*\s+up|follow(?:ed|s)|came?\s+true|actual(?:ly)?|happen(?:ed)?|turn(?:ed)?\s+out|against\s+(?:its|their|the)\s+(?:own\s+)?(?:guidance|targets?)|within|beat|miss(?:ed)?|do\s+what)\b/i;
export const asksWhatFollowed = (question: string): boolean => (PROMISE.test(question) && FOLLOWED.test(question)) || /\bsaid\s+(?:vs\.?|versus|and)\s+(?:delivered|reported|done|did)\b/i.test(question) || /\bdid\s+(?:they|it|\p{Lu}\p{L}+)\s+do\s+what\b/iu.test(question);
