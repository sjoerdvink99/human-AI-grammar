// Deterministic tool steps of System X. Shared by the server and the browser.
// Every exported function is named after the grammar step it implements.

/**
 * @typedef {{ audience: string, count: number, domains: string, analogyStyle: string, locale: string }} AnalogySettings
 * @typedef {{
 *   id: string, object: string, description: string, dimension: string,
 *   target_label: string, target_value: number, target_unit: string,
 *   object_value: number, object_unit: string,
 *   familiarity?: number, source_note?: string,
 *   base_unit?: string, target_base?: number, object_base?: number
 * }} AnalogyObject
 * @typedef {AnalogyObject & { ratio: number, ratio_display: string, direction: 'times' | 'fraction' }} CalculatedAnalogy
 * @typedef {{ id: string, sentence: string }} AnalogySentence
 * @typedef {{ simplicity: number, conciseness: number, readability: number, familiarity: number }} RankingWeights
 * @typedef {{ id: string, metrics: RankingWeights, total: number }} RankingScore
 * @typedef {{ id: string, sentence: string, score: RankingScore, rank: number }} RankedAnalogy
 * @typedef {{ subjects: string[], styles: string[], colors: string[], composition: string[] }} DesignKeywords
 */

/** @type {AnalogySettings} */
export const DEFAULT_SETTINGS = {
  audience: 'general newspaper readers',
  count: 8,
  domains: 'everyday objects, landmarks, sports, food, animals',
  analogyStyle: 'size or quantity comparison',
  locale: 'international',
};

export const DEFAULT_FEW_SHOT_EXAMPLES = [
  'The Great Pacific Garbage Patch covers about 1.6 million km², roughly three times the area of France.',
  'A blue whale weighs about as much as 30 African elephants.',
  'The 4 billion tonnes of ice lost each year would fill about 1.6 million Olympic swimming pools.',
];

/** @type {RankingWeights} */
export const DEFAULT_WEIGHTS = { simplicity: 1, conciseness: 0.5, readability: 0.5, familiarity: 1 };

export const METRIC_LABELS = {
  simplicity: 'Number simplicity',
  conciseness: 'Conciseness',
  readability: 'Readability',
  familiarity: 'Familiarity',
};

/**
 * P1.1 [tool compose]: data_sentence + analogy_settings + few_shot_examples -> analogy_prompt
 * @param {string} dataSentence
 * @param {AnalogySettings} settings
 * @param {string[]} fewShotExamples
 */
export function composeAnalogyPrompt(dataSentence, settings, fewShotExamples) {
  const examples = fewShotExamples.filter((e) => e.trim()).map((e, i) => `${i + 1}. ${e.trim()}`).join('\n');
  return [
    `Data sentence: "${dataSentence.trim()}"`,
    '',
    `Find ${settings.count} concrete, familiar reference objects that the quantity in the data sentence can be compared to (${settings.analogyStyle}).`,
    `Audience: ${settings.audience}. Cultural context: ${settings.locale}. Prefer objects from these domains: ${settings.domains}.`,
    'Each object must share a measurable dimension with the quantity (e.g. area, length, mass, volume, count, duration, energy, money) and have a well-known typical value.',
    'Use a variety of objects; do not repeat the same object.',
    examples ? `\nExamples of good data analogies:\n${examples}` : '',
  ].join('\n');
}

/** Round to a reader-friendly number with at most two significant digits. */
export function niceNumber(x) {
  if (!Number.isFinite(x) || x <= 0) return String(x);
  const digits = Math.floor(Math.log10(x));
  const sig = 2;
  const factor = Math.pow(10, digits - sig + 1);
  const rounded = Math.round(x / factor) * factor;
  if (rounded >= 1e9) return `${+(rounded / 1e9).toFixed(1)} billion`;
  if (rounded >= 1e6) return `${+(rounded / 1e6).toFixed(1)} million`;
  if (rounded >= 1e3) return Math.round(rounded).toLocaleString('en-US');
  return String(+rounded.toPrecision(2));
}

/**
 * P1.5 [tool execute]: analogy_objects_3 -> calculated_analogies_1
 * Divides the target quantity by the object quantity in their common base unit.
 * @param {AnalogyObject[]} objects
 * @returns {CalculatedAnalogy[]}
 */
export function executeAnalogies(objects) {
  /** @type {CalculatedAnalogy[]} */
  const out = [];
  for (const o of objects) {
    const t = Number(o.target_base);
    const b = Number(o.object_base);
    if (!(t > 0) || !(b > 0)) continue; // cannot compute; drop
    const ratio = t / b;
    if (ratio >= 1) {
      out.push({ ...o, ratio, ratio_display: `${niceNumber(ratio)} times`, direction: 'times' });
    } else {
      const inv = 1 / ratio;
      const display = ratio >= 0.1 ? `${Math.round(ratio * 100)}% of` : `1/${niceNumber(inv)} of`;
      out.push({ ...o, ratio, ratio_display: display, direction: 'fraction' });
    }
  }
  return out;
}

/**
 * P1.6 [tool compose]: calculated_analogies_1 -> analogy_sentences_1 (template sentences)
 * @param {CalculatedAnalogy[]} calculated
 * @returns {AnalogySentence[]}
 */
export function composeSentences(calculated) {
  return calculated.map((c) => {
    const label = c.target_label.trim();
    const subject = label.charAt(0).toUpperCase() + label.slice(1);
    const sentence = `${subject} is about ${c.ratio_display} the ${c.dimension} of ${c.object}.`;
    return { id: c.id, sentence };
  });
}

/** Extract the leading number of a ratio display ("1.6 million times" -> "1.6"). */
export function ratioToken(display) {
  const m = display.match(/[\d][\d,.]*/);
  return m ? m[0] : '';
}

/**
 * Validation for P1.7: a polished sentence must keep the calculated number.
 * @param {string} polished
 * @param {CalculatedAnalogy} calc
 */
export function preservesNumber(polished, calc) {
  const token = ratioToken(calc.ratio_display).replace(/,/g, '');
  if (!token) return true;
  const plain = polished.replace(/,/g, '');
  if (plain.includes(token)) return true;
  // Accept spelled-out small numbers.
  const words = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
  const n = Number(token);
  if (Number.isInteger(n) && n < words.length && new RegExp(`\\b${words[n]}\\b`, 'i').test(polished)) return true;
  if (calc.direction === 'fraction' && n === 2 && /\bhalf\b/i.test(polished)) return true;
  if (calc.direction === 'times' && n === 2 && /\b(twice|double)\b/i.test(polished)) return true;
  return false;
}

function countSyllables(word) {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return 0;
  if (w.length <= 3) return 1;
  const groups = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '').match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups ? groups.length : 1);
}

const clamp01 = (x) => Math.max(0, Math.min(1, x));

/**
 * P1.8 / P2.2 [tool evaluate]: analogy sentences (+ weights) -> ranking_scores
 * @param {{ id: string, sentence: string }[]} sentences
 * @param {CalculatedAnalogy[]} calculated  carries ratio and familiarity per id
 * @param {RankingWeights} weights
 * @returns {RankingScore[]}
 */
export function evaluateAnalogies(sentences, calculated, weights = DEFAULT_WEIGHTS) {
  const byId = new Map(calculated.map((c) => [c.id, c]));
  return sentences.map((s) => {
    const c = byId.get(s.id);
    // Number simplicity: magnitudes between ~1.5x and ~20x are easiest to imagine; round numbers help.
    let simplicity = 0.5;
    if (c) {
      const r = c.ratio >= 1 ? c.ratio : 1 / c.ratio;
      const lg = Math.log10(r);
      const mag = lg < Math.log10(1.5) ? 0.8 : lg <= Math.log10(20) ? 1 : clamp01(1 - (lg - Math.log10(20)) / 3);
      const token = ratioToken(c.ratio_display).replace(/[,.]/g, '').replace(/0+$/, '');
      const round = token.length <= 1 ? 1 : token.length === 2 ? 0.6 : 0.3;
      simplicity = 0.7 * mag + 0.3 * round;
    }
    const words = s.sentence.split(/\s+/).filter(Boolean);
    const conciseness = clamp01(1 - (words.length - 15) / 30);
    const syllables = words.reduce((a, w) => a + countSyllables(w), 0);
    const sentencesCount = Math.max(1, (s.sentence.match(/[.!?]+/g) || []).length);
    const flesch = 206.835 - 1.015 * (words.length / sentencesCount) - 84.6 * (syllables / Math.max(1, words.length));
    const readability = clamp01(flesch / 100);
    const familiarity = c && c.familiarity ? clamp01((c.familiarity - 1) / 4) : 0.5;
    const metrics = { simplicity, conciseness, readability, familiarity };
    const wsum = Object.values(weights).reduce((a, b) => a + b, 0);
    const total =
      wsum > 0
        ? Object.keys(metrics).reduce((a, k) => a + metrics[k] * (weights[k] ?? 0), 0) / wsum
        : 0;
    return { id: s.id, metrics, total };
  });
}

/**
 * P1.9 / P2.3 [tool rank]: sentences + ranking_scores -> ranked_analogies
 * @param {{ id: string, sentence: string }[]} sentences
 * @param {RankingScore[]} scores
 * @returns {RankedAnalogy[]}
 */
export function rankAnalogies(sentences, scores) {
  const byId = new Map(scores.map((s) => [s.id, s]));
  return sentences
    .filter((s) => byId.has(s.id))
    .map((s) => ({ id: s.id, sentence: s.sentence, score: /** @type {RankingScore} */ (byId.get(s.id)), rank: 0 }))
    .sort((a, b) => b.score.total - a.score.total)
    .map((r, i) => ({ ...r, rank: i + 1 }));
}

/**
 * P3.4 [tool compose]: selected_keywords (+ theme, design_keywords for categories) -> image_prompts
 * One prompt per selected subject keyword; selected style, colour, and composition keywords are applied to all.
 * @param {string} theme
 * @param {DesignKeywords} keywords
 * @param {string[]} selected
 * @returns {string[]}
 */
export function composeImagePrompts(theme, keywords, selected) {
  const sel = new Set(selected);
  const pick = (/** @type {string[]} */ list) => list.filter((k) => sel.has(k));
  const subjects = pick(keywords.subjects);
  const styles = pick(keywords.styles);
  const colors = pick(keywords.colors);
  const composition = pick(keywords.composition);
  const modifiers = [
    styles.length ? `Style: ${styles.join(', ')}.` : '',
    colors.length ? `Colours: ${colors.join(', ')}.` : '',
    composition.length ? `Composition: ${composition.join(', ')}.` : '',
  ].filter(Boolean).join(' ');
  const items = subjects.length ? subjects : ['the main scene of the theme'];
  return items.map(
    (s) => `A single isolated illustration element of ${s}, for an infographic with the theme: ${theme.trim()} ${modifiers}`.trim()
  );
}
