// One function per process (or per server-side part of a process). Hidden code never leaves this module
// except through the token store used to continue process 1 into process 2.
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { callModel } from './model.ts';
import * as P from './prompts.ts';
import {
  annotateBuggyCode, appendTurn, assignLabels, composeThread, diffLines, extractAnnotated,
  extractKeywords, extractNumberedExplanations, normalizeCode, selectSuggestions,
} from './tools.ts';
import type {
  ContextV2Result, DocumentationRequest, ExampleRequest, ExplainResult, FixV1Result, FixV2Result,
  GeneralV1Result, GeneralV2Result, KeywordExampleResult, PseudocodeResult, Thread, WriteV1Result, WriteV2Result,
} from '../shared/types.ts';

const names = z.array(z.string()).default([]);

// Server-side store for general_hidden_code_v2_1 so process 2 can continue from process 1.
const hiddenCodeStore = new Map<string, string>();

// ---------------- Process 1 ----------------
export async function generalV2(question: string): Promise<GeneralV2Result> {
  const prompt = P.composeGeneralPromptV2(question); // tool_1 compose
  const out = await callModel({
    role: 'model_2', task: P.TASK_GENERAL_V2, prompt, // model_2 generate~
    schema: z.object({ answer: z.string().min(1), code: z.string().default(''), function_names: names, followup_suggestions: names }),
  });
  const thread = composeThread('v2', question, out.answer); // tool_1 compose
  const hasHiddenCode = out.code.trim().length > 0;
  let codeToken: string | undefined;
  if (hasHiddenCode) {
    codeToken = randomUUID();
    hiddenCodeStore.set(codeToken, out.code);
  }
  return {
    thread, functionNames: out.function_names,
    followupSuggestions: out.followup_suggestions.slice(0, 3), hasHiddenCode, codeToken,
  };
}

// ---------------- Process 2 (and the translate+extract tail of 6 and 7) ----------------
async function translateToPseudocode(hiddenCode: string): Promise<PseudocodeResult> {
  const annotated = await callModel({ role: 'model_2', task: P.TASK_TRANSLATE_V2, prompt: P.composeTranslatePrompt(hiddenCode) }); // model_2 translate~
  const { text, explanations } = extractAnnotated(annotated); // tool_1 extract
  if (/[;{}]\s*$/m.test(text)) {
    // validation: pseudocode must not leak C syntax; strip trailing semicolons/braces if the model slipped
    const cleaned = explanations.map((e) => ({ ...e, text: e.text.replace(/[;{}]+\s*$/, '') }));
    return { pseudocode: cleaned.map((e) => e.text).join('\n'), explanations: cleaned };
  }
  return { pseudocode: text, explanations };
}

export async function pseudocodeFromToken(token: string): Promise<PseudocodeResult> {
  const code = hiddenCodeStore.get(token);
  if (!code) throw new Error('Unknown or expired code token');
  return translateToPseudocode(code);
}

// ---------------- Process 6 ----------------
export async function contextV2(code: string, question: string): Promise<ContextV2Result> {
  const prompt = P.composeContextPrompt({ code, question }); // tool_1 compose
  const out = await callModel({
    role: 'model_2', task: P.TASK_CONTEXT_V2, prompt, // model_2 generate~
    schema: z.object({ answer: z.string().min(1), code: z.string().default(''), function_names: names }),
  });
  const pseudo = out.code.trim() ? await translateToPseudocode(out.code) : { pseudocode: '', explanations: [] };
  return { answer: out.answer, functionNames: out.function_names, ...pseudo };
}

// ---------------- Process 7 ----------------
export async function writeV2(requirements: string): Promise<WriteV2Result> {
  const prompt = P.composeWritePrompt(requirements); // tool_1 compose
  const out = await callModel({
    role: 'model_2', task: P.TASK_WRITE_V2, prompt, // model_2 generate~
    schema: z.object({ code: z.string().min(1), function_names: names }),
  });
  return { functionNames: out.function_names, ...(await translateToPseudocode(out.code)) };
}

// ---------------- Process 8 / 18 ----------------
async function explain(role: 'model_1' | 'model_2', code: string): Promise<ExplainResult> {
  const prompt = P.composeExplainPrompt(code); // tool_1 compose
  const out = await callModel({
    role, task: role === 'model_2' ? P.TASK_EXPLAIN_V2 : P.TASK_EXPLAIN_V1, prompt, // model expand~
    schema: z.object({ summary: z.string().min(1), explained_code: z.string().min(1), function_names: names }),
  });
  return {
    code, summary: out.summary,
    lineExplanations: extractNumberedExplanations(code, out.explained_code), // tool_1 extract
    functionNames: role === 'model_2' ? out.function_names : [],
  };
}
export const explainV2 = (code: string) => explain('model_2', code);
export const explainV1 = (code: string) => explain('model_1', code);

// ---------------- Process 10 ----------------
export async function fixV2(buggyCode1: string, debugContext: string): Promise<FixV2Result> {
  const buggyCode2 = normalizeCode(buggyCode1); // tool_1 modify
  const fixPrompt = P.composeFixPrompt({ code: buggyCode2, context: debugContext }); // tool_1 compose
  const fix = await callModel({
    role: 'model_2', task: P.TASK_FIX_V2, prompt: fixPrompt, // model_2 modify~
    schema: z.object({ fixed_code: z.string().min(1), summary: z.string().min(1) }),
  });
  const hiddenFixed = normalizeCode(fix.fixed_code);
  const matches = diffLines(buggyCode2, hiddenFixed); // tool_2 match
  const labels = assignLabels(buggyCode2, hiddenFixed, matches); // tool_1 assign
  const annotated1 = annotateBuggyCode(buggyCode2, labels);
  if (labels.every((l) => l === 'unchanged')) {
    return {
      annotatedCode: buggyCode2, summary: fix.summary, labels,
      lineExplanations: buggyCode2.split('\n').map((text, line) => ({ line, text, explanation: '' })),
    };
  }
  const expanded = await callModel({
    role: 'model_2', task: P.TASK_FIX_EXPLAIN_V2, // model_2 expand~
    prompt: P.composeFixExplainPrompt({ annotated: annotated1, fixed: hiddenFixed, summary: fix.summary }),
    schema: z.object({ annotated_code: z.string().min(1) }),
  });
  const lineExplanations = extractNumberedExplanations(buggyCode2, expanded.annotated_code) // tool_1 extract
    .map((e) => (labels[e.line] === 'unchanged' ? { ...e, explanation: '' } : e));
  return { annotatedCode: buggyCode2, summary: fix.summary, labels, lineExplanations };
}

// ---------------- Processes 12, 13, 23 ----------------
const TASK_FOLLOWUP_V1 = `Answer the student's follow-up question about C programming in Markdown, using the conversation so far. Do not give complete solution code.`;

export async function followup(thread: Thread, question: string, suggested: boolean): Promise<Thread> {
  const role = thread.system === 'v2' ? 'model_2' : 'model_1';
  const prompt = P.composeFollowupPrompt(thread, question); // tool_1 compose
  const answer = await callModel({ role, task: role === 'model_2' ? P.TASK_FOLLOWUP_V2 : TASK_FOLLOWUP_V1, prompt }); // generate~
  // tool_1 compose: free follow-up loops back to general_thread_v*_1; a suggested follow-up yields general_thread_v2_2
  return appendTurn(thread, { question, answer, kind: suggested ? 'suggested_followup' : 'followup' }, suggested);
}

// ---------------- Process 15 ----------------
export async function generalV1(question: string): Promise<GeneralV1Result> {
  const marked = await callModel({ role: 'model_1', task: P.TASK_GENERAL_V1, prompt: P.composeGeneralPromptV1(question) });
  const { answer, keywords } = extractKeywords(marked); // tool_1 extract
  return { thread: composeThread('v1', question, answer), answer, keywords }; // tool_1 compose
}

// ---------------- Process 16 ----------------
export async function contextV1(code: string, question: string): Promise<{ answer: string }> {
  const answer = await callModel({ role: 'model_1', task: P.TASK_CONTEXT_V1, prompt: P.composeContextPrompt({ code, question }) });
  return { answer };
}

// ---------------- Process 17 ----------------
export async function writeV1(requirements: string): Promise<WriteV1Result> {
  return callModel({
    role: 'model_1', task: P.TASK_WRITE_V1, prompt: P.composeWritePrompt(requirements), // model_1 decompose~
    schema: z.object({ subgoals: z.array(z.string()).min(1), pseudocode: z.string().min(1) }),
  });
}

// ---------------- Process 19 ----------------
export async function fixV1(code: string, context: string): Promise<FixV1Result> {
  const out = await callModel({
    role: 'model_1', task: P.TASK_FIX_V1, prompt: P.composeFixPrompt({ code, context }), // model_1 modify~
    schema: z.object({ fixed_code: z.string().default(''), suggestions: z.array(z.string()).min(1) }),
  });
  return { suggestions: selectSuggestions(out.fixed_code, out.suggestions) }; // tool_1 select
}

// ---------------- Processes 20, 21, 22 ----------------
export async function keywordExample(keyword: string, request: ExampleRequest): Promise<KeywordExampleResult> {
  return callModel({
    role: 'model_1', task: P.TASK_KEYWORD_EXAMPLE_V1, prompt: P.composeExamplePrompt(keyword, request),
    schema: z.object({ code: z.string().min(1), explanation: z.string().min(1) }),
  });
}
export async function keywordDocs(keyword: string, request: DocumentationRequest): Promise<{ documentation: string }> {
  const documentation = await callModel({ role: 'model_1', task: P.TASK_KEYWORD_DOCS_V1, prompt: P.composeDocumentationPrompt(keyword, request) });
  return { documentation };
}
export async function keywordQuestion(keyword: string, question: string): Promise<{ answer: string }> {
  const answer = await callModel({ role: 'model_1', task: P.TASK_KEYWORD_QUESTION_V1, prompt: P.composeKeywordQuestionPrompt(keyword, question) });
  return { answer };
}

