// Deterministic [tool …] steps and output validation used by the server.

/**
 * Process 3, [tool compose]: statement + rationale + rating + revision_feedback + iteration_history_1
 * -> iteration_history_2 + regeneration_prompt_1
 */
export function composeRegenerationPrompt({ statement, rationale, rating, revisionFeedback, history }) {
  const versions = Array.isArray(history?.versions) ? history.versions : [];
  const past = versions
    .map((v, i) => `  v${i + 1}: "${v.text}"${v.rating ? ` (rated ${v.rating}/5)` : ''}${v.feedback ? ` — feedback: ${v.feedback}` : ''}`)
    .join('\n');
  const regenerationPrompt = [
    'Revise the experience statement below.',
    `Current statement: "${statement}"`,
    `Current rationale: ${rationale}`,
    `User rating of current statement: ${rating}/5`,
    `User revision feedback: ${revisionFeedback || '(none given — improve based on the rating)'}`,
    past ? `Earlier versions (do not repeat them):\n${past}` : '',
  ].filter(Boolean).join('\n');
  const historyNext = {
    versions: [
      ...versions.slice(0, -1),
      { ...(versions.at(-1) || { text: statement, rationale }), rating, feedback: revisionFeedback, prompt: regenerationPrompt },
    ],
  };
  return { regenerationPrompt, history: historyNext };
}

const clean = (s) => String(s ?? '').trim();

/** Validate the generated experience statements collection. */
export function validateStatements(data) {
  const arr = Array.isArray(data) ? data : data?.statements;
  if (!Array.isArray(arr)) throw new Error('Expected a list of statements');
  const items = arr
    .map((x) => ({ text: clean(x.statement ?? x.text), rationale: clean(x.rationale) }))
    .filter((x) => x.text && x.rationale);
  if (items.length < 1) throw new Error('Model returned no valid statements');
  return items.slice(0, 8);
}

/** Validate a single revised statement. */
export function validateStatement(data) {
  const text = clean(data?.statement ?? data?.text);
  const rationale = clean(data?.rationale);
  if (!text) throw new Error('Model returned an empty statement');
  if (text.length > 600) throw new Error('Statement too long');
  return { text, rationale: rationale || '(no rationale returned)' };
}

/** Validate free-text profile output. */
export function validateProfile(text) {
  const t = clean(text).replace(/^```[a-z]*\n?|```$/g, '').trim();
  if (t.length < 20) throw new Error('Profile too short');
  return t;
}
