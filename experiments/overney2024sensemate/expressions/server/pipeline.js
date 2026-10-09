// Process 3: snippet_1 -> [model_1 translate] -> embeddings_1 -> [model_2 extract] -> rationales_1*
//            -> [model_2 assign] -> theme_predictions_1* + confidence_scores_1* -> [tool compose] -> recommendations_1*
import { callModel as defaultCallModel } from './model.js';
import { clamp01, composeRecommendations, validateAssignments, validateRationales } from './logic.js';

/** Fixed semantic dimensions of the model_1 embedding (independent of the codebook). */
export const EMBEDDING_DIMENSIONS = [
  'positive sentiment',
  'negative sentiment',
  'emotional intensity',
  'work and tasks',
  'social relationships',
  'family and home',
  'health and wellbeing',
  'technology and tools',
  'time and scheduling',
  'organization and management',
  'personal growth',
  'uncertainty or concern',
];

// model_1: an encoder role. Its own configuration (system prompt).
const MODEL_1_SYSTEM =
  'You are a text encoder. You map a text to a fixed-length semantic vector. ' +
  'You output only JSON, no prose.';

// model_2: a theme classifier configured with the codebook (its label set).
function model2System(codebook) {
  const themes = codebook.themes.map((t) => `- ${t.name}: ${t.definition}`).join('\n');
  return (
    'You are a qualitative-coding assistant that works with this fixed codebook of themes:\n' +
    themes +
    '\nYou output only JSON, no prose.'
  );
}

/** [model_1 translate]: snippet_1 -> embeddings_1 */
export async function translateToEmbedding(snippet, callModel = defaultCallModel) {
  const dims = EMBEDDING_DIMENSIONS.map((d, i) => `${i}: ${d}`).join('\n');
  const out = await callModel({
    role: 'model_1',
    system: MODEL_1_SYSTEM,
    prompt:
      `Encode the text below as a vector with exactly ${EMBEDDING_DIMENSIONS.length} values between 0 and 1, ` +
      `one per dimension, in this order:\n${dims}\n\n` +
      `Text:\n"""${snippet.text}"""\n\nReturn {"embedding": [numbers]}.`,
  });
  const v = Array.isArray(out?.embedding) ? out.embedding : [];
  return EMBEDDING_DIMENSIONS.map((_, i) => clamp01(v[i]));
}

/** [model_2 extract]: snippet_1 + embeddings_1 -> rationales_1* */
export async function extractRationales(snippet, embeddings, codebook, callModel = defaultCallModel) {
  const profile = EMBEDDING_DIMENSIONS.map((d, i) => `${d}=${embeddings[i].toFixed(2)}`).join(', ');
  const out = await callModel({
    role: 'model_2',
    system: model2System(codebook),
    prompt:
      `Snippet:\n"""${snippet.text}"""\n\nSemantic profile of the snippet: ${profile}\n\n` +
      'Extract the short spans of the snippet (a phrase or clause, at most one sentence each) that are evidence ' +
      'for any theme in the codebook. Copy every span verbatim, character for character, from the snippet. ' +
      'Return between 0 and 6 spans as {"rationales": ["span", ...]}.',
  });
  return validateRationales(snippet.text, out?.rationales);
}

/** [model_2 assign]: snippet_1 + rationales_1* -> theme_predictions_1* + confidence_scores_1* */
export async function assignThemes(snippet, rationales, codebook, callModel = defaultCallModel) {
  if (rationales.length === 0) return { theme_predictions: [], confidence_scores: [] };
  const list = rationales.map((r, i) => `${i}: "${r}"`).join('\n');
  const out = await callModel({
    role: 'model_2',
    system: model2System(codebook),
    prompt:
      `Snippet:\n"""${snippet.text}"""\n\nEvidence spans:\n${list}\n\n` +
      'For each span, assign the single best-fitting codebook theme (use the exact theme name) and a confidence ' +
      'between 0 and 1 that the theme applies to the snippet because of this span. ' +
      'Return {"assignments": [{"index": 0, "theme": "...", "confidence": 0.0}, ...]}.',
  });
  return validateAssignments(codebook, rationales, out?.assignments);
}

/** Full process 3. Returns intermediate representations too, so the UI can show them. */
export async function recommendThemes(snippet, codebook, callModel = defaultCallModel) {
  const embeddings = await translateToEmbedding(snippet, callModel);
  const rationales = await extractRationales(snippet, embeddings, codebook, callModel);
  const { theme_predictions, confidence_scores } = await assignThemes(snippet, rationales, codebook, callModel);
  const recommendations = composeRecommendations(rationales, theme_predictions, confidence_scores);
  return { embeddings, rationales, theme_predictions, confidence_scores, recommendations };
}
