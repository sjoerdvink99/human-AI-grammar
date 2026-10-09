// Deterministic [tool ...] steps and output validation. Pure functions, unit-tested.

/** P2 [tool extract]: code_1 + codebook_1 -> code_definition_1 + code_example_1 */
export function extractCode(codebook, code) {
  const entry = codebook.themes.find((t) => t.name === code);
  if (!entry) throw new Error(`Unknown code: ${code}`);
  return { code_definition: entry.definition, code_example: entry.example };
}

/** Validate a model-proposed rationale: must be an exact (trimmed) substring of the snippet. */
export function validateRationales(snippetText, rationales) {
  const seen = new Set();
  const out = [];
  for (const r of Array.isArray(rationales) ? rationales : []) {
    if (typeof r !== 'string') continue;
    const span = r.trim().replace(/^["'“”]+|["'“”]+$/g, '').trim();
    if (span.length < 3 || seen.has(span)) continue;
    if (!snippetText.includes(span)) continue;
    seen.add(span);
    out.push(span);
  }
  return out;
}

export function clamp01(x) {
  const n = Number(x);
  if (!Number.isFinite(n)) return 0;
  return Math.min(1, Math.max(0, n));
}

/**
 * Validate model_2 assign output: one prediction per rationale, theme must be in the codebook.
 * Returns parallel arrays theme_predictions / confidence_scores aligned with rationales (null theme = dropped).
 */
export function validateAssignments(codebook, rationales, assignments) {
  const names = new Map(codebook.themes.map((t) => [t.name.toLowerCase(), t.name]));
  const theme_predictions = [];
  const confidence_scores = [];
  rationales.forEach((_, i) => {
    const a = Array.isArray(assignments) ? assignments.find((x) => x && Number(x.index) === i) : null;
    const theme = a && typeof a.theme === 'string' ? names.get(a.theme.trim().toLowerCase()) ?? null : null;
    theme_predictions.push(theme);
    confidence_scores.push(theme ? clamp01(a.confidence) : 0);
  });
  return { theme_predictions, confidence_scores };
}

/** P3 [tool compose]: rationales + theme_predictions + confidence_scores -> recommendations_1* */
export function composeRecommendations(rationales, theme_predictions, confidence_scores) {
  const byTheme = new Map();
  rationales.forEach((span, i) => {
    const theme = theme_predictions[i];
    if (!theme) return;
    const rec = byTheme.get(theme) ?? { theme, rationales: [], scores: [] };
    rec.rationales.push(span);
    rec.scores.push(confidence_scores[i]);
    byTheme.set(theme, rec);
  });
  return [...byTheme.values()]
    .map((r) => ({
      id: `rec_${r.theme.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
      theme: r.theme,
      confidence: Math.round(Math.max(...r.scores) * 100) / 100,
      rationales: r.rationales,
    }))
    .sort((a, b) => b.confidence - a.confidence);
}

/** P5 [tool assign]: recommendation + decision -> accepted_theme (or null when rejected) */
export function assignAcceptedTheme(recommendation, decision) {
  return decision === 'accept' ? recommendation.theme : null;
}

/** P8 [tool compose]: recommendation + decision -> questions_1* */
export function composeQuestions(recommendation, decision) {
  const t = recommendation.theme;
  if (decision === 'accept') {
    return [
      `Did the highlighted rationale explain why "${t}" applies?`,
      `Was the confidence (${Math.round(recommendation.confidence * 100)}%) about right?`,
      `Would you have applied "${t}" without this recommendation?`,
    ];
  }
  return [
    `Is "${t}" unrelated to this snippet?`,
    `Did the highlighted text point to the wrong part of the snippet?`,
    `Was the confidence (${Math.round(recommendation.confidence * 100)}%) too high?`,
  ];
}

/** P7 [tool compose]: snippet + corrected_rationale (+ what it corrects) -> rationale_feedback_1 */
export function composeRationaleFeedback({ snippet, recommendation, visible_rationale, corrected_rationale }) {
  if (!snippet.text.includes(corrected_rationale)) throw new Error('Corrected rationale must be text from the snippet');
  return {
    type: 'rationale_feedback',
    snippet_id: snippet.id,
    theme: recommendation?.theme ?? null,
    original_rationale: visible_rationale,
    corrected_rationale,
    at: new Date().toISOString(),
  };
}

/** P9 [tool compose]: snippet + missed_theme + missed_theme_rationale -> missed_theme_feedback_1 */
export function composeMissedThemeFeedback({ snippet, missed_theme, missed_theme_rationale }) {
  if (!snippet.text.includes(missed_theme_rationale)) throw new Error('Rationale must be text from the snippet');
  return {
    type: 'missed_theme_feedback',
    snippet_id: snippet.id,
    missed_theme,
    rationale: missed_theme_rationale,
    at: new Date().toISOString(),
  };
}

/** P9 candidates: human_themes not covered by recommendations */
export function missedThemes(human_themes, recommendations) {
  const rec = new Set((recommendations ?? []).map((r) => r.theme));
  return (human_themes ?? []).filter((t) => !rec.has(t));
}
