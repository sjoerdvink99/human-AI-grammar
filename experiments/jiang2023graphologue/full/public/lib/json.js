/** Extract the first JSON object from model text (tolerates code fences and prose). */
export function extractJson(text) {
  const cleaned = text.replace(/```(?:json)?/g, '');
  const start = cleaned.indexOf('{'); const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('No JSON object in model output');
  return JSON.parse(cleaned.slice(start, end + 1));
}

/**
 * Validate corrected_sentences: [{index:int, sentence:string}].
 * @returns {{index:number, sentence:string}[]}
 */
export function validateCorrections(obj, sentenceCount) {
  const arr = Array.isArray(obj?.sentences) ? obj.sentences : [];
  return arr.filter((s) => Number.isInteger(s?.index) && s.index >= 0 && s.index < sentenceCount && typeof s.sentence === 'string' && s.sentence.trim())
    .map((s) => ({ index: s.index, sentence: s.sentence.trim() }));
}
