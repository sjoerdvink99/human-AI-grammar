// One function per process in design.json. Names follow the design's identifiers.
import { callModel } from './model.js';
import * as P from './prompts.js';
import {
  stripCodeBlocks, extractPseudocode, cRatio, looksLikeC, extractLineComments,
  extractFixExplanations, leaksCode, extractKeywords,
} from './parse.js';
import { matchLines, assignChangeLabels } from './diff.js';
import { normalizeCode } from './normalize.js';
import { matchFunctionDocs } from './cdocs.js';
import { newThread, getThread, appendToThread } from './store.js';

const req = (v, name, max = 20000) => {
  const s = String(v ?? '').trim();
  if (!s) throw Object.assign(new Error(`${name} is required`), { status: 400 });
  if (s.length > max) throw Object.assign(new Error(`${name} is too long`), { status: 400 });
  return s;
};
const names = (xs) => (Array.isArray(xs) ? xs.map(String).filter(Boolean).slice(0, 12) : []);

// ======================================================================= V2

/** Process 1 — General Question (V2) (+ process 4 tool_3 match on its function names). */
export async function generalQuestionV2({ question }) {
  const general_question = req(question, 'question', 4000);
  const general_prompt = P.composeGeneralPromptV2(general_question); // tool_1 compose
  const out = await callModel(general_prompt); // model_2 generate~
  const general_answer = stripCodeBlocks(out.answer);
  const general_hidden_code = String(out.code || '').trim();
  const general_function_names = names(out.functions);
  const general_followup_suggestions = names(out.followups).slice(0, 3);
  // tool_1 compose -> general_thread_v2_1
  const general_thread = newThread({
    version: 'v2', mode: 'general', studentMessage: general_question,
    context: { hidden_code: general_hidden_code },
  });
  appendToThread(general_thread, 'assistant', general_answer);
  // Process 4 — tool_3 match
  const general_function_documentations = matchFunctionDocs(general_function_names);
  return {
    threadId: general_thread.id,
    answer: general_answer,
    hasCode: Boolean(general_hidden_code),
    functions: general_function_documentations,
    followups: general_followup_suggestions,
  };
}

/** model_2 translate~ -> tool_1 extract (shared by processes 2, 6, 7). Validates "no C in pseudocode". */
async function translateToPseudocode(hidden_code) {
  let parsed;
  for (const strict of [false, true]) {
    const out = await callModel(P.composeTranslatePrompt(hidden_code, strict)); // model_2 translate~
    parsed = extractPseudocode(out.annotated_pseudocode); // tool_1 extract
    if (parsed.pseudocode.trim() && cRatio(parsed.pseudocode) < 0.25) return parsed;
  }
  // Last resort: drop lines that still look like C rather than showing code.
  const lines = parsed.pseudocode.split('\n');
  const keep = lines.map((l) => (looksLikeC(l) ? l.replace(/\S.*$/, '(step hidden)') : l));
  return { pseudocode: keep.join('\n'), explanations: parsed.explanations };
}

/** Process 2 — Generate Interactive Pseudocode (from general_hidden_code_v2_1). */
export async function generateInteractivePseudocode({ threadId }) {
  const thread = getThread(threadId);
  if (!thread) throw Object.assign(new Error('Unknown thread'), { status: 404 });
  const general_hidden_code = thread.context.hidden_code;
  if (!general_hidden_code) return { pseudocode: '', explanations: [] };
  if (thread.context.pseudocode) return thread.context.pseudocode; // carried forward, not recomputed
  const r = await translateToPseudocode(general_hidden_code);
  thread.context.pseudocode = r;
  return r;
}

/** Process 6 — Question from Code (V2). */
export async function questionFromCodeV2({ code, question }) {
  const context_code = req(code, 'code');
  const context_question = req(question, 'question', 4000);
  const context_prompt = P.composeContextPromptV2(context_code, context_question); // tool_1 compose
  const out = await callModel(context_prompt); // model_2 generate~
  const context_answer = stripCodeBlocks(out.answer);
  const context_hidden_code = String(out.code || '').trim();
  const context_function_names = names(out.functions);
  let pseudo = { pseudocode: '', explanations: [] };
  if (context_hidden_code) pseudo = await translateToPseudocode(context_hidden_code); // translate~ + extract
  const thread = newThread({
    version: 'v2', mode: 'context', studentMessage: `${context_question}\n\n(about the code provided)`,
    context: { code: context_code, hidden_code: context_hidden_code },
  });
  appendToThread(thread, 'assistant', context_answer);
  return {
    threadId: thread.id,
    answer: context_answer,
    pseudocode: pseudo.pseudocode,
    explanations: pseudo.explanations,
    functions: matchFunctionDocs(context_function_names),
  };
}

/** Process 7 — Help Write Code (V2). */
export async function helpWriteCodeV2({ requirements }) {
  const program_requirements = req(requirements, 'requirements', 6000);
  const write_code_prompt = P.composeWriteCodePromptV2(program_requirements); // tool_1 compose
  const out = await callModel(write_code_prompt); // model_2 generate~
  const write_hidden_code = String(out.code || '').replace(/^```\w*\n?|```$/g, '').trim();
  if (!write_hidden_code) throw Object.assign(new Error('Model produced no implementation; try regenerating'), { status: 502 });
  const write_function_names = names(out.functions);
  const { pseudocode, explanations } = await translateToPseudocode(write_hidden_code);
  const thread = newThread({
    version: 'v2', mode: 'write', studentMessage: program_requirements,
    context: { hidden_code: write_hidden_code },
  });
  appendToThread(thread, 'assistant', `Pseudocode:\n${pseudocode}`);
  return { threadId: thread.id, pseudocode, explanations, functions: matchFunctionDocs(write_function_names) };
}

/** Process 8 — Explain Code (V2). */
export async function explainCodeV2({ code }) {
  const explain_code = normalizeCode(req(code, 'code'));
  const explain_prompt = P.composeExplainPromptV2(explain_code); // tool_1 compose
  const out = await callModel(explain_prompt); // model_2 expand~
  const code_summary = stripCodeBlocks(out.summary);
  const code_line_explanations = extractLineComments(explain_code, out.explained_code); // tool_1 extract
  const thread = newThread({ version: 'v2', mode: 'explain', studentMessage: 'Explain this code.', context: { code: explain_code } });
  appendToThread(thread, 'assistant', code_summary);
  return {
    threadId: thread.id,
    code: explain_code,
    summary: code_summary,
    explanations: code_line_explanations,
    functions: matchFunctionDocs(names(out.functions)),
  };
}

/** Process 10 — Help Fix Code (V2). */
export async function helpFixCodeV2({ code, context }) {
  const buggy_code_v2_1 = req(code, 'code');
  const debug_context = String(context || '').trim().slice(0, 4000);
  const buggy_code_v2_2 = normalizeCode(buggy_code_v2_1); // tool_1 modify
  const fix_prompt = P.composeFixPromptV2(buggy_code_v2_2, debug_context); // tool_1 compose
  const out = await callModel(fix_prompt); // model_2 modify~
  const hidden_fixed_code = normalizeCode(String(out.fixed_code || '').replace(/^```\w*\n?|```\s*$/g, ''));
  const fix_summary = stripCodeBlocks(out.summary);
  const code_line_matches = matchLines(buggy_code_v2_2, hidden_fixed_code); // tool_2 match
  const { annotated: annotated_buggy_code_v2_1, labels: code_change_labels } =
    assignChangeLabels(buggy_code_v2_2, hidden_fixed_code, code_line_matches); // tool_1 assign

  let line_fix_explanations = [];
  if (code_change_labels.length) {
    let explanations = new Map();
    for (const strict of [false, true]) {
      const r = await callModel(P.composeFixExplainPromptV2(
        annotated_buggy_code_v2_1, hidden_fixed_code, fix_summary, code_change_labels, strict)); // model_2 expand~
      const annotated_buggy_code_v2_2 = String(r.annotated_code || '');
      explanations = extractFixExplanations(annotated_buggy_code_v2_2); // tool_1 extract
      const leaked = [...explanations.values()].some((e) => leaksCode(e, hidden_fixed_code));
      if (!leaked) break;
      if (strict) for (const [k, v] of explanations) if (leaksCode(v, hidden_fixed_code)) explanations.set(k, 'Look closely at this location; compare it to the intended behaviour described above.');
    }
    line_fix_explanations = code_change_labels.map((l) => ({
      ...l,
      explanation: stripCodeBlocks(explanations.get(l.id) || 'A change is needed here.'),
    }));
  }
  return {
    code: buggy_code_v2_2,
    summary: fix_summary,
    labels: code_change_labels,
    fixes: line_fix_explanations,
  };
}

/** Processes 12 / 13 — follow-up questions (V2) and 23 (V1). */
export async function followUp({ threadId, question, suggested }) {
  const thread = getThread(threadId);
  if (!thread) throw Object.assign(new Error('Unknown thread'), { status: 404 });
  const q = req(question, 'question', 4000);
  let prompt;
  if (thread.version === 'v1') prompt = P.composeFollowupPromptV1(thread, q); // P23 compose
  else if (suggested) prompt = P.composeSuggestedFollowupPrompt(thread, q); // P13 compose
  else prompt = P.composeFollowupPromptV2(thread, q); // P12 compose
  const out = await callModel(prompt); // generate~
  const answer = thread.version === 'v2' ? stripCodeBlocks(out.answer) : String(out.answer || '');
  appendToThread(thread, 'student', q); // tool_1 compose -> thread
  appendToThread(thread, 'assistant', answer);
  return { threadId, answer };
}

// ======================================================================= V1

/** Process 15 — General Question (V1). */
export async function generalQuestionV1({ question }) {
  const general_question = req(question, 'question', 4000);
  const out = await callModel(P.composeGeneralPromptV1(general_question)); // model_1 generate~
  const { answer, keywords, segments } = extractKeywords(out.marked_answer); // tool_1 extract
  const thread = newThread({ version: 'v1', mode: 'general', studentMessage: general_question, context: { answer } });
  appendToThread(thread, 'assistant', answer); // tool_1 compose
  return { threadId: thread.id, answer, keywords, segments };
}

/** Process 16 — Question from Code (V1). */
export async function questionFromCodeV1({ code, question }) {
  const out = await callModel(P.composeContextPromptV1(req(code, 'code'), req(question, 'question', 4000)));
  return { answer: String(out.answer || '') };
}

/** Process 17 — Help Write Code (V1). */
export async function helpWriteCodeV1({ requirements }) {
  const out = await callModel(P.composeWriteCodePromptV1(req(requirements, 'requirements', 6000))); // model_1 decompose~
  return { subgoals: names(out.subgoals).slice(0, 20), pseudocode: String(out.pseudocode || '') };
}

/** Process 18 — Explain Code (V1). */
export async function explainCodeV1({ code }) {
  const explain_code = normalizeCode(req(code, 'code'));
  const out = await callModel(P.composeExplainPromptV1(explain_code)); // model_1 expand~
  return { code: explain_code, summary: String(out.summary || ''), explanations: extractLineComments(explain_code, out.explained_code) };
}

/** Process 19 — Help Fix Code (V1): tool_1 select keeps only the suggestions. */
export async function helpFixCodeV1({ code, context }) {
  const out = await callModel(P.composeFixPromptV1(req(code, 'code'), String(context || '').slice(0, 4000))); // model_1 modify~
  const fix_suggestions = names(out.suggestions).map(stripCodeBlocks); // hidden_fixed_code_v1 is dropped here
  return { suggestions: fix_suggestions };
}

/** Processes 20–22 — Inline Code Exploration on a selected keyword. */
export async function inlineExploration({ threadId, keyword, action, question }) {
  const thread = getThread(threadId);
  if (!thread || thread.version !== 'v1') throw Object.assign(new Error('Unknown thread'), { status: 404 });
  const kw = req(keyword, 'keyword', 80);
  if (action === 'example') {
    const out = await callModel(P.composeExamplePrompt(kw)); // P20
    return { action, keyword: kw, code: String(out.code || '').replace(/^```\w*\n?|```\s*$/g, ''), explanation: String(out.explanation || '') };
  }
  if (action === 'documentation') {
    const out = await callModel(P.composeDocumentationPrompt(kw)); // P21
    return { action, keyword: kw, documentation: String(out.documentation || '') };
  }
  if (action === 'question') {
    const out = await callModel(P.composeKeywordQuestionPrompt(kw, req(question, 'question', 2000), thread.context.answer)); // P22
    return { action, keyword: kw, question, answer: String(out.answer || '') };
  }
  throw Object.assign(new Error('Unknown action'), { status: 400 });
}
