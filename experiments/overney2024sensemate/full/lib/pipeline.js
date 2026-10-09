// P3 Generate theme recommendations.
// snippet_1 -> [model_1 translate]~ -> embeddings_1
//           -> [model_2 extract]~   -> rationales_1*
//           -> [model_2 assign]     -> theme_predictions_1* + confidence_scores_1*
//           -> [tool compose]       -> recommendations_1*
import { tokenize, cleanIndices } from './text.js';

/** Codebook-independent semantic axes of the emulated word-embedding space (model_1). */
export const EMBEDDING_DIMS = [
  'affect',        // -1 negative ... +1 positive feeling
  'social',        // relationships, people, groups
  'economic',      // money, work, cost, business
  'place',         // physical locations, buildings, nature
  'institutional', // organizations, authorities, services
  'bodily',        // body, health, physical sensation
  'movement',      // travel, motion, access
  'temporal',      // time, change, duration
];

const numberedWords = (words) => words.map((w, i) => `${i}:${w}`).join(' ');

// ---------------- model_1 translate ----------------
export async function translateEmbeddings(callModel, snippet) {
  const { words } = tokenize(snippet.text);
  const schema = {
    type: 'object',
    properties: {
      vectors: {
        type: 'array',
        description: 'one vector per word, in word order',
        items: { type: 'array', items: { type: 'number' }, minItems: EMBEDDING_DIMS.length, maxItems: EMBEDDING_DIMS.length },
      },
    },
    required: ['vectors'],
  };
  const system =
    'You are a word embedding model. You map each word of a text, in context, to a dense vector. ' +
    'You never explain; you only return the vectors.';
  const prompt =
    `Embed every word of the text below into an ${EMBEDDING_DIMS.length}-dimensional vector. ` +
    `The dimensions, in order, are: ${EMBEDDING_DIMS.join(', ')}. ` +
    'Each value is between -1 and 1 (for "affect": -1 very negative, +1 very positive; for the others: 0 unrelated, 1 strongly related, negative values allowed for opposites). ' +
    'Function words should have values near 0. Return exactly one vector per numbered word, in order.\n\n' +
    `Words (${words.length}):\n${numberedWords(words)}`;
  const out = await callModel({ role: 'model_1 translate', system, prompt, schema });
  return validateEmbeddings(out, words.length);
}

export function validateEmbeddings(out, n) {
  const d = EMBEDDING_DIMS.length;
  const raw = Array.isArray(out?.vectors) ? out.vectors : [];
  const vectors = [];
  for (let i = 0; i < n; i++) {
    const v = Array.isArray(raw[i]) ? raw[i] : [];
    vectors.push(Array.from({ length: d }, (_, k) => clamp(Number(v[k]) || 0, -1, 1)));
  }
  return { dims: EMBEDDING_DIMS, vectors };
}

// ---------------- model_2 extract ----------------
export async function extractRationales(callModel, codebook, snippet, embeddings) {
  const { words } = tokenize(snippet.text);
  const schema = {
    type: 'object',
    properties: {
      rationales: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            themeId: { type: 'string', enum: codebook.map((t) => t.id) },
            indices: { type: 'array', items: { type: 'integer' } },
          },
          required: ['themeId', 'indices'],
        },
      },
    },
    required: ['rationales'],
  };
  // Theme specifications are the configuration of the nine theme-specific extractors.
  const extractors = codebook.map((t) => `- extractor "${t.id}" (${t.name}): ${t.definition}`).join('\n');
  const system =
    'You emulate nine theme-specific rationale extraction networks (generator part of a rationalized RNN). ' +
    'Each extractor selects a short, sparse, mostly contiguous subset of words from the input that is sufficient evidence for its theme. ' +
    'If a text contains no evidence for a theme, that extractor selects nothing. Select at most 12 words per theme.\n\n' +
    `Extractors:\n${extractors}`;
  const embLines = embeddings.vectors
    .map((v, i) => `${i}:${words[i]} [${v.map((x) => x.toFixed(2)).join(',')}]`)
    .join('\n');
  const prompt =
    'Run every extractor over the input. Return one entry per extractor with the selected word indices.\n\n' +
    `Text: ${snippet.text}\n\n` +
    `Word embeddings (dims: ${embeddings.dims.join(',')}):\n${embLines}`;
  const out = await callModel({ role: 'model_2 extract', system, prompt, schema });
  return validateRationales(out, codebook, words.length);
}

export function validateRationales(out, codebook, n) {
  const byTheme = new Map();
  for (const r of Array.isArray(out?.rationales) ? out.rationales : []) {
    if (!codebook.some((t) => t.id === r?.themeId)) continue; // theme must exist in the codebook
    byTheme.set(r.themeId, cleanIndices(r.indices, n));
  }
  return codebook.map((t) => ({ themeId: t.id, indices: byTheme.get(t.id) || [] }));
}

// ---------------- model_2 assign ----------------
export async function assignThemes(callModel, codebook, snippet, rationales) {
  const { words } = tokenize(snippet.text);
  const schema = {
    type: 'object',
    properties: {
      predictions: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            themeId: { type: 'string', enum: codebook.map((t) => t.id) },
            applies: { type: 'boolean' },
            confidence: { type: 'number', minimum: 0, maximum: 1 },
          },
          required: ['themeId', 'applies', 'confidence'],
        },
      },
    },
    required: ['predictions'],
  };
  const classifiers = codebook.map((t) => `- classifier "${t.id}" (${t.name}): ${t.definition}`).join('\n');
  const system =
    'You emulate the encoder/classifier part of nine theme-specific rationalized RNNs. ' +
    'Each classifier predicts whether its theme applies to the text, judging from the rationale words its extractor selected, ' +
    'and outputs a calibrated confidence between 0 and 1 that the theme applies.\n\n' +
    `Classifiers:\n${classifiers}`;
  const ratLines = rationales
    .map((r) => `- ${r.themeId}: ${r.indices.length ? r.indices.map((i) => words[i]).join(' ') : '(no words selected)'}`)
    .join('\n');
  const prompt =
    'Classify the text for every theme. Return one entry per classifier.\n\n' +
    `Text: ${snippet.text}\n\nSelected rationale words per theme:\n${ratLines}`;
  const out = await callModel({ role: 'model_2 assign', system, prompt, schema });
  return validatePredictions(out, codebook, rationales);
}

export function validatePredictions(out, codebook, rationales) {
  const byTheme = new Map();
  for (const p of Array.isArray(out?.predictions) ? out.predictions : []) {
    if (!codebook.some((t) => t.id === p?.themeId)) continue;
    byTheme.set(p.themeId, p);
  }
  const theme_predictions = [];
  const confidence_scores = [];
  for (const t of codebook) {
    const p = byTheme.get(t.id);
    const hasEvidence = (rationales.find((r) => r.themeId === t.id)?.indices.length || 0) > 0;
    // A theme without any rationale cannot be recommended: there would be nothing to show as reason.
    theme_predictions.push({ themeId: t.id, applies: Boolean(p?.applies) && hasEvidence });
    confidence_scores.push({ themeId: t.id, confidence: clamp(Number(p?.confidence) || 0, 0, 1) });
  }
  return { theme_predictions, confidence_scores };
}

// ---------------- tool compose ----------------
export function composeRecommendations(codebook, rationales, theme_predictions, confidence_scores) {
  return theme_predictions
    .filter((p) => p.applies)
    .map((p) => {
      const theme = codebook.find((t) => t.id === p.themeId);
      return {
        themeId: p.themeId,
        name: theme.name,
        confidence: confidence_scores.find((c) => c.themeId === p.themeId)?.confidence ?? 0,
        rationale: rationales.find((r) => r.themeId === p.themeId)?.indices ?? [],
      };
    })
    .sort((a, b) => b.confidence - a.confidence);
}

/** Full P3 pipeline. Returns every intermediate representation. */
export async function generateRecommendations(callModel, codebook, snippet) {
  const embeddings = await translateEmbeddings(callModel, snippet);
  const rationales = await extractRationales(callModel, codebook, snippet, embeddings);
  const { theme_predictions, confidence_scores } = await assignThemes(callModel, codebook, snippet, rationales);
  const recommendations = composeRecommendations(codebook, rationales, theme_predictions, confidence_scores);
  return { snippetId: snippet.id, text: snippet.text, embeddings, rationales, theme_predictions, confidence_scores, recommendations };
}

function clamp(x, lo, hi) {
  return Math.min(hi, Math.max(lo, x));
}
