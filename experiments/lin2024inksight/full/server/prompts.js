// [model modify]~ steps. One prompt per operation, built only from the preceding state.

import { callModel, parseJsonAnswer } from './model.js';

const NUM_RE = /-?\d[\d,]*(?:\.\d+)?/g;
const normNum = (s) => String(Number(s.replace(/,/g, '')));

/** Numbers in `text` that do not occur in `sources` (guards against invented figures). */
export function inventedNumbers(text, sources) {
  const allowed = new Set();
  for (const s of sources) for (const m of s.match(NUM_RE) || []) allowed.add(normNum(m));
  return (text.match(NUM_RE) || []).map(normNum).filter((n) => !allowed.has(n) && !/^[0-9]$/.test(n));
}

function validateText(text, sources, maxLen) {
  if (typeof text !== 'string' || !text.trim()) return 'empty text';
  if (text.length > maxLen) return `text longer than ${maxLen} characters`;
  if (/[#*`]/.test(text)) return 'markdown is not allowed';
  const bad = inventedNumbers(text, sources);
  if (bad.length) return `numbers not present in the drafts: ${bad.join(', ')}`;
  return null;
}

const DOC_SYSTEM = `You polish template-generated sentences about data an analyst selected on a chart into documentation of the finding, for a computational notebook.
Rules:
- Write 1 to 3 fluent sentences of plain prose (no markdown, no bullet points).
- Merge redundant statements, keep the most important fact first.
- Use only the facts in the draft sentences. Copy every number exactly as written; never compute, round, or invent numbers.
- Do not speculate about causes.
Answer with only a JSON object: {"documentation": "<text>"}`;

/** sketch_1 + draft_texts_1* -> documentation_1 */
export async function polishDocumentation({ draft_texts }) {
  const drafts = (draft_texts || []).filter((s) => typeof s === 'string' && s.trim());
  if (!drafts.length) throw new Error('draft_texts is empty');
  const fallback = drafts.join(' ');
  let feedback = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const prompt =
      `Draft sentences:\n${drafts.map((d, i) => `${i + 1}. ${d}`).join('\n')}\n` +
      (feedback ? `\nYour previous answer was rejected: ${feedback}. Fix it.\n` : '');
    try {
      const answer = parseJsonAnswer(await callModel({ system: DOC_SYSTEM, prompt }));
      const err = validateText(answer.documentation, drafts, 600);
      if (!err) return { documentation: answer.documentation.trim(), source: 'model' };
      feedback = err;
    } catch (e) {
      feedback = e.message;
      if (/disabled|ENOENT|timed out/.test(e.message)) break;
    }
  }
  return { documentation: fallback, source: 'template', warning: feedback };
}

const CMP_SYSTEM = `You polish template sentences that each describe one possible comparison for a single data item an analyst selected on a chart.
Rules:
- Rewrite each sentence separately into one fluent sentence of plain prose; keep them in the same order.
- Make the comparison scope (what the item is compared against) explicit at the start of each sentence.
- Copy every number exactly as written; never compute or invent numbers.
Answer with only a JSON object: {"texts": ["<sentence 1>", "<sentence 2>", ...]} with exactly one entry per draft.`;

/** comparison_drafts_1* -> comparison_texts_1* */
export async function polishComparisons({ comparison_drafts }) {
  const drafts = (comparison_drafts || []).filter((s) => typeof s === 'string' && s.trim());
  if (!drafts.length) throw new Error('comparison_drafts is empty');
  let feedback = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const prompt =
      `Draft sentences:\n${drafts.map((d, i) => `${i + 1}. ${d}`).join('\n')}\n` +
      (feedback ? `\nYour previous answer was rejected: ${feedback}. Fix it.\n` : '');
    try {
      const answer = parseJsonAnswer(await callModel({ system: CMP_SYSTEM, prompt }));
      if (!Array.isArray(answer.texts) || answer.texts.length !== drafts.length) {
        feedback = `expected exactly ${drafts.length} texts`;
        continue;
      }
      const errs = answer.texts.map((t, i) => validateText(t, [drafts[i]], 400)).filter(Boolean);
      if (!errs.length) return { comparison_texts: answer.texts.map((t) => t.trim()), source: 'model' };
      feedback = errs.join('; ');
    } catch (e) {
      feedback = e.message;
      if (/disabled|ENOENT|timed out/.test(e.message)) break;
    }
  }
  return { comparison_texts: drafts, source: 'template', warning: feedback };
}
