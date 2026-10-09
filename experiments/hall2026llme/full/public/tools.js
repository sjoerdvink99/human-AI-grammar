// Deterministic tool steps (the "tool" actor = this web application).
// Shared by the browser (ES module import) and the Node tests.

/**
 * P3 [tool select]: from experience_statements_1* + rationales_1*, pick the
 * next statement to refine (first one not yet accepted) and initialise its
 * iteration_history_1 with the generated version.
 * Returns the index, or -1 when all are accepted.
 */
export function selectNextStatement(items) {
  return items.findIndex((it) => it.accepted == null);
}

/** Build the refinement items from the generated collections. */
export function initItems(experienceStatements, rationales) {
  return experienceStatements.map((statement, i) => ({
    statement,
    rationale: rationales[i],
    history: [{ version: 1, statement, rationale: rationales[i], rating: null, feedback: null }],
    accepted: null,
  }));
}

/**
 * P3 [tool compose]: rating_1 + revision_feedback_1 + iteration_history_1
 * -> iteration_history_2 + regeneration_prompt_1.
 */
export function composeRegeneration(item, rating, revisionFeedback) {
  const r = Number(rating);
  if (!Number.isInteger(r) || r < 1 || r > 5) throw new Error('Rating must be an integer 1–5');
  const feedback = String(revisionFeedback || '').trim();
  if (!feedback) throw new Error('Please describe what you want changed');
  const history = item.history.map((h) => ({ ...h }));
  const last = history[history.length - 1];
  last.rating = r;
  last.feedback = feedback;
  const regenerationPrompt =
    `Revise the experience statement below.\n` +
    `Current statement (version ${last.version}): "${item.statement}"\n` +
    `The user rated its fit with the target role ${r} out of 5.\n` +
    `The user's feedback: ${feedback}\n` +
    `Keep what earlier feedback asked for unless this feedback overrides it. ` +
    `Stay truthful to the resume; do not invent experience.`;
  return { history, regenerationPrompt };
}

/** Close the loop: the model's revision becomes the current statement. */
export function applyRevision(item, history, revised) {
  const version = history[history.length - 1].version + 1;
  return {
    ...item,
    statement: revised.statement,
    rationale: revised.rationale,
    history: [...history, { version, statement: revised.statement, rationale: revised.rationale, rating: null, feedback: null }],
  };
}

/** P3 [human select] -> accepted_statement_1. */
export function acceptStatement(item) {
  return { ...item, accepted: item.statement };
}

/** P3 [tool compose]: accepted_statement_1 -> accepted_statements_1*. */
export function gatherAccepted(items) {
  return items.filter((it) => it.accepted != null).map((it) => it.accepted);
}

/** Word-level diff (LCS) for the side-by-side comparison. */
export function wordDiff(a, b) {
  const A = a.split(/(\s+)/).filter((t) => t !== '');
  const B = b.split(/(\s+)/).filter((t) => t !== '');
  const n = A.length, m = B.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const left = [], right = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (A[i] === B[j]) { left.push({ t: A[i], k: 'same' }); right.push({ t: B[j], k: 'same' }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) left.push({ t: A[i++], k: 'del' });
    else right.push({ t: B[j++], k: 'add' });
  }
  while (i < n) left.push({ t: A[i++], k: 'del' });
  while (j < m) right.push({ t: B[j++], k: 'add' });
  return { left, right };
}
