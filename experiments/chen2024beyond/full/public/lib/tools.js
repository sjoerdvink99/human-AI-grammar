// Deterministic "tool" transformations of the design.
// Shared by the server (process 1, 3) and the browser (process 2 re-ranking).
// Every exported function is named after the step it implements; see README "Design → code".

export const STRATEGIES = {
  repetition: {
    label: 'Repetition',
    hint: 'The number equals N copies of a familiar object (“as much as 14 football pitches”).',
    objectGuidance: 'objects noticeably SMALLER than the data value, so the data equals a countable number (about 2 to 1,000) of them',
    targetRatio: 10,
  },
  comparison: {
    label: 'Comparison',
    hint: 'The number is compared with one familiar object of similar size (“about the size of Wales”).',
    objectGuidance: 'objects of roughly the SAME magnitude as the data value (between one tenth and ten times)',
    targetRatio: 1,
  },
  fraction: {
    label: 'Fraction',
    hint: 'The number is a share of a larger familiar whole (“a quarter of France”).',
    objectGuidance: 'familiar wholes noticeably LARGER than the data value, so the data is a recognisable share (about 1% to 90%) of them',
    targetRatio: 0.25,
  },
};

export const INPUT_FORMATS = ['sentence', 'structured'];
export const SCORE_KEYS = ['similarity', 'familiarity', 'concreteness'];
export const DEFAULT_WEIGHTS = { similarity: 1, familiarity: 1, concreteness: 1 };

const MULTIPLIERS = { thousand: 1e3, k: 1e3, million: 1e6, mn: 1e6, billion: 1e9, bn: 1e9, trillion: 1e12 };
const CURRENCY = { $: 'US dollars', '€': 'euros', '£': 'pounds' };
const TWO_WORD_UNIT_PREFIX = new Set(['square', 'cubic', 'metric', 'light', 'short', 'long', 'fluid', 'nautical', 'kilowatt', 'megawatt', 'gigawatt', 'terawatt']);

/** Find the first quantity (value + unit) in a sentence. Returns null when there is no number. */
export function parseQuantity(sentence) {
  const re = /([$€£])?\s*(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s*(%|thousand|million|billion|trillion|mn|bn|k)?(?![\w])/i;
  const m = re.exec(sentence || '');
  if (!m) return null;
  let value = Number(m[2].replace(/,/g, '') + (m[3] || ''));
  const mult = (m[4] || '').toLowerCase();
  if (MULTIPLIERS[mult]) value *= MULTIPLIERS[mult];
  let unit;
  if (m[1]) unit = CURRENCY[m[1]];
  else if (mult === '%') unit = 'percent';
  else {
    const rest = sentence.slice(m.index + m[0].length).trim().split(/\s+/).map((w) => w.replace(/[.,;:!?)"']+$/, ''));
    const first = (rest[0] || '').toLowerCase();
    unit = TWO_WORD_UNIT_PREFIX.has(first) && rest[1] ? `${rest[0]} ${rest[1]}` : rest[0] || 'units';
  }
  return { value, unit, raw: m[0].trim(), subject: sentence.trim() };
}

/** Validate analogy_settings and resolve the data quantity for either input format. */
export function validateSettings(dataSentence, settings) {
  const s = settings || {};
  if (!INPUT_FORMATS.includes(s.input_format)) throw new Error(`input_format must be one of ${INPUT_FORMATS.join(', ')}`);
  if (!STRATEGIES[s.strategy]) throw new Error(`strategy must be one of ${Object.keys(STRATEGIES).join(', ')}`);
  if (s.input_format === 'structured') {
    const value = Number(s.value);
    if (!Number.isFinite(value) || value <= 0) throw new Error('Structured input needs a positive numeric value.');
    if (!s.unit || !String(s.unit).trim()) throw new Error('Structured input needs a unit.');
    const subject = String(s.subject || dataSentence || '').trim();
    if (!subject) throw new Error('Structured input needs a subject (what the number measures).');
    return { value, unit: String(s.unit).trim(), raw: `${value} ${s.unit}`, subject };
  }
  if (!dataSentence || !dataSentence.trim()) throw new Error('Enter a sentence that contains a number.');
  const q = parseQuantity(dataSentence);
  if (!q || !(q.value > 0)) throw new Error('No positive number found in the sentence. Switch the input format to “structured” to enter it explicitly.');
  return q;
}

/** P1.1 [tool compose]: data_sentence + analogy_settings + few_shot_examples → analogy_prompt */
export function composeAnalogyPrompt(dataSentence, settings, fewShotExamples, count = 8) {
  const quantity = validateSettings(dataSentence, settings);
  const strategy = STRATEGIES[settings.strategy];
  const examples = (fewShotExamples || []).map((e) => `- ${e}`).join('\n');
  const prompt = [
    `Data sentence: "${quantity.subject}"`,
    `Quantity to make relatable: ${formatNumber(quantity.value)} ${quantity.unit}`,
    `Analogy strategy: ${strategy.label} — ${strategy.hint}`,
    '',
    `Propose ${count} different familiar, everyday objects, places or things that a general audience knows well and whose measurement in the same dimension as the quantity (e.g. area, length, mass, volume, time, money, count) is well known.`,
    `Choose ${strategy.objectGuidance}.`,
    `Give each object's typical measurement as a number in the unit "${quantity.unit}" (convert if needed), a one-sentence description, and rate how familiar (1-5) and how concrete / easy to picture (1-5) it is.`,
    'Prefer objects related to the topic of the data sentence when possible. Do not repeat objects.',
    '',
    'Example analogies of this strategy:',
    examples || '- (none)',
  ].join('\n');
  return { prompt, quantity };
}

/** Validate generated analogy_objects records; drops invalid ones, clamps ratings, keeps/assigns ids. */
export function validateObjects(list, prev = []) {
  if (!Array.isArray(list)) throw new Error('Model output is missing the objects list.');
  const out = [];
  const seen = new Set();
  list.forEach((o, i) => {
    if (!o || typeof o !== 'object') return;
    const name = String(o.name || '').trim();
    const value = Number(o.value);
    if (!name || !Number.isFinite(value) || value <= 0) return;
    let id = String(o.id || prev[i]?.id || `obj${i + 1}`);
    while (seen.has(id)) id += '_';
    seen.add(id);
    out.push({
      id,
      name,
      value,
      unit: String(o.unit || '').trim(),
      description: String(o.description || '').trim(),
      familiarity: clampRating(o.familiarity),
      concreteness: clampRating(o.concreteness),
    });
  });
  if (!out.length) throw new Error('The model returned no usable analogy objects.');
  return out;
}

function clampRating(r) {
  const n = Math.round(Number(r));
  return Number.isFinite(n) ? Math.min(5, Math.max(1, n)) : 3;
}

/** P1.5 [tool execute]: analogy_objects_3 → calculated_analogies */
export function executeCalculations(objects, quantity, strategyKey) {
  return objects.map((o) => {
    const ratio = quantity.value / o.value;
    let relation;
    let display;
    let key;
    if (strategyKey === 'repetition') {
      relation = 'times_count';
      display = formatNumber(ratio);
      key = display;
    } else if (strategyKey === 'comparison' && ratio >= 0.9 && ratio <= 1.1) {
      relation = 'same';
      display = 'about the same as';
      key = null;
    } else if (ratio >= 1) {
      relation = 'times';
      display = formatNumber(ratio);
      key = display;
    } else if (ratio >= 0.01) {
      relation = 'percent';
      display = `${formatNumber(ratio * 100)}%`;
      key = formatNumber(ratio * 100);
    } else {
      relation = 'one_in';
      display = `1/${formatNumber(1 / ratio)}`;
      key = formatNumber(1 / ratio);
    }
    return { id: o.id, object: o, data_value: quantity.value, data_unit: quantity.unit, ratio, relation, display, key_number: key };
  });
}

/** P1.6 [tool compose]: calculated_analogies → analogy_sentences_1 (templates) */
export function composeSentences(calculated, quantity) {
  const q = `${formatNumber(quantity.value)} ${quantity.unit}`;
  return calculated.map((c) => {
    const n = c.object.name;
    let text;
    switch (c.relation) {
      case 'times_count': text = `${q} is about as much as ${c.display} × ${n} put together.`; break;
      case 'same': text = `${q} is about the same as ${n}.`; break;
      case 'times': text = `${q} is about ${c.display} times ${n}.`; break;
      case 'percent': text = `${q} is about ${c.display} of ${n}.`; break;
      default: text = `${q} is about ${c.display} of ${n}.`;
    }
    return { id: c.id, text };
  });
}

/** Validation for P1.7: a polished sentence must keep the calculated number; otherwise keep the template. */
export function mergePolished(templates, polished, calculated) {
  const byId = new Map((polished || []).map((p) => [String(p.id), String(p.text || '').trim()]));
  return templates.map((t) => {
    const calc = calculated.find((c) => c.id === t.id);
    const text = byId.get(t.id);
    if (!text) return { ...t, polish_rejected: 'missing' };
    if (calc?.key_number && !stripCommas(text).includes(stripCommas(calc.key_number))) {
      return { ...t, polish_rejected: `number ${calc.key_number} not preserved` };
    }
    return { id: t.id, text };
  });
}

const stripCommas = (s) => String(s).replace(/,/g, '');

/** P1.8 / P2.2 [tool evaluate]: calculated analogies (+ weights) → ranking_scores */
export function evaluateAnalogies(calculated, strategyKey, weights = DEFAULT_WEIGHTS) {
  const target = STRATEGIES[strategyKey]?.targetRatio ?? 1;
  const w = normaliseWeights(weights);
  return calculated.map((c) => {
    const similarity = Math.exp(-0.7 * Math.abs(Math.log10(c.ratio / target)));
    const familiarity = (c.object.familiarity - 1) / 4;
    const concreteness = (c.object.concreteness - 1) / 4;
    const total = w.similarity * similarity + w.familiarity * familiarity + w.concreteness * concreteness;
    return { id: c.id, similarity, familiarity, concreteness, total };
  });
}

export function normaliseWeights(weights) {
  const w = {};
  let sum = 0;
  for (const k of SCORE_KEYS) {
    w[k] = Math.max(0, Number(weights?.[k]) || 0);
    sum += w[k];
  }
  if (sum === 0) return { similarity: 1 / 3, familiarity: 1 / 3, concreteness: 1 / 3 };
  for (const k of SCORE_KEYS) w[k] /= sum;
  return w;
}

/** P1.9 / P2.3 [tool rank]: sentences + scores → ranked_analogies (descending total) */
export function rankAnalogies(sentences, scores, calculated) {
  const scoreById = new Map(scores.map((s) => [s.id, s]));
  return sentences
    .map((s) => ({ id: s.id, text: s.text, scores: scoreById.get(s.id), calc: calculated.find((c) => c.id === s.id) }))
    .sort((a, b) => b.scores.total - a.scores.total)
    .map((r, i) => ({ ...r, rank: i + 1 }));
}

/** Validate the design-keyword record from P3.1. */
export function validateDesignKeywords(raw) {
  const clean = (arr) => [...new Set((Array.isArray(arr) ? arr : []).map((s) => String(s).trim()).filter(Boolean))].slice(0, 10);
  const theme = String(raw?.theme || '').trim();
  const design_keywords = {
    visual_attributes: clean(raw?.visual_attributes),
    objects: clean(raw?.objects),
    backgrounds: clean(raw?.backgrounds),
  };
  if (!theme) throw new Error('The model returned no theme.');
  if (!design_keywords.objects.length) throw new Error('The model returned no object keywords.');
  return { theme, design_keywords };
}

/** P3.4 [tool compose]: theme + selected_keywords → image_prompts */
export function composeImagePrompts(theme, selectedKeywords) {
  const pick = (cat) => selectedKeywords.filter((k) => k.category === cat).map((k) => k.text.trim()).filter(Boolean);
  const attrs = pick('visual_attributes');
  const style = attrs.length ? attrs.join(', ') : 'flat vector illustration, simple shapes, harmonious colours';
  const prompts = [];
  pick('objects').forEach((kw, i) => prompts.push({
    id: `obj${i + 1}`, kind: 'object', keyword: kw,
    prompt: `A single ${kw}, drawn as an isolated element with a transparent background and no scenery. Style: ${style}. It is one piece of an illustration about: ${theme}.`,
  }));
  pick('backgrounds').forEach((kw, i) => prompts.push({
    id: `bg${i + 1}`, kind: 'background', keyword: kw,
    prompt: `A background scene of ${kw} that fills the whole frame, without foreground objects or text. Style: ${style}. It is the backdrop of an illustration about: ${theme}.`,
  }));
  if (!prompts.length) throw new Error('Select at least one object or background keyword.');
  return prompts;
}

/** Validate + sanitise a generated SVG material (output check for model_2). */
export function sanitizeSvg(svg) {
  let s = String(svg || '');
  const start = s.search(/<svg[\s>]/i);
  const end = s.toLowerCase().lastIndexOf('</svg>');
  if (start < 0 || end < start) throw new Error('Generated material is not an SVG image.');
  s = s.slice(start, end + 6);
  if (s.length > 300_000) throw new Error('Generated SVG is too large.');
  s = s
    .replace(/<script[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject\s*>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(?:xlink:)?href\s*=\s*("|')\s*(?!#|data:image\/)[^"']*\1/gi, '')
    .replace(/javascript:/gi, '');
  if (!/xmlns=/.test(s.slice(0, s.indexOf('>')))) s = s.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  if (!/viewBox=/i.test(s.slice(0, s.indexOf('>')))) s = s.replace(/<svg/i, '<svg viewBox="0 0 512 512"');
  return s;
}

/** Human-friendly rounding: 2 significant digits, words for millions and above. */
export function formatNumber(x) {
  if (!Number.isFinite(x)) return String(x);
  const abs = Math.abs(x);
  const words = [[1e12, 'trillion'], [1e9, 'billion'], [1e6, 'million']];
  for (const [v, w] of words) if (abs >= v) return `${trimSig(x / v)} ${w}`;
  if (abs >= 100) return Math.round(Number(x.toPrecision(2))).toLocaleString('en-US');
  return trimSig(x);
}

function trimSig(x) {
  return String(Number(x.toPrecision(2)));
}
