// tool_1 compose steps: each builds a prompt only from the representations in the preceding state,
// plus the operation-specific task instructions for the model.
import type { DocumentationRequest, ExampleRequest, Thread } from '../shared/types.ts';
import { EXPLAIN_MARKER, numberLines, threadAsText } from './tools.ts';

// ================= v2 (model_2) =================

export const TASK_GENERAL_V2 = `Answer a student's conceptual question about C programming.
Return JSON with fields:
- "answer": a clear, beginner-friendly explanation in Markdown. Do NOT include C code blocks; at most short inline identifiers.
- "code": a short, complete, correct C snippet illustrating the answer (or "" if code would not help). This code is hidden from the student.
- "function_names": names of C standard-library / POSIX functions used in "code" or mentioned in the answer (e.g. ["malloc","free"]).
- "followup_suggestions": 2-3 short follow-up questions the student could ask next.`;

/** general_question_v2_1 → general_prompt_v2_1 */
export const composeGeneralPromptV2 = (question: string) => `Student question:\n${question}`;

export const TASK_TRANSLATE_V2 = `Translate C code into line-by-line pseudocode for a student who must write the real code themselves.
Rules:
- Use plain English pseudocode (indentation shows nesting). Never write C syntax, semicolons or braces.
- After each non-trivial pseudocode line append " ${EXPLAIN_MARKER} " followed by a one-sentence explanation of why that step is needed.
- Output only the annotated pseudocode lines, no fences, no commentary.`;

/** *_hidden_code → prompt for model_2 translate */
export const composeTranslatePrompt = (hiddenCode: string) => `C code:\n${hiddenCode}`;

export const TASK_CONTEXT_V2 = `A student asks a question about their own C code.
Return JSON with fields:
- "answer": a helpful Markdown answer that refers to their code. Do NOT write corrected code or C code blocks.
- "code": a short correct C snippet that illustrates the idea behind your answer (hidden from the student; "" if unnecessary).
- "function_names": C library functions relevant to the answer.`;

/** context_code_v2_1 + context_question_v2_1 → context_prompt_v2_1 (record) */
export const composeContextPrompt = (p: { code: string; question: string }) =>
  JSON.stringify({ student_code: p.code, student_question: p.question }, null, 2);

export const TASK_WRITE_V2 = `A student describes a program or function they need to write in C.
Write a correct, simple C implementation (it will be hidden from the student and turned into pseudocode).
Return JSON with fields:
- "code": the C implementation.
- "function_names": C library functions the implementation uses.`;

/** program_requirements_v2_1 → write_code_prompt_v2_1 */
export const composeWritePrompt = (requirements: string) => `Program requirements:\n${requirements}`;

export const TASK_EXPLAIN_V2 = `Explain a student's C code.
You receive the code as a numbered listing "N | code".
Return JSON with fields:
- "summary": 2-4 sentences in Markdown summarizing what the code does.
- "explained_code": the same numbered listing, where you append "  //${EXPLAIN_MARKER} <explanation>" to each line that deserves an explanation (skip blank lines and lone braces). Keep line numbers unchanged.
- "function_names": C library functions the code calls.`;

/** explain_code_v2_1 → explain_prompt_v2_1 (record) */
export const composeExplainPrompt = (code: string) => JSON.stringify({ numbered_code: numberLines(code) }, null, 2);

export const TASK_FIX_V2 = `A student's C code has a bug. Fix it with the smallest possible changes, keeping their style, variable names and line layout.
Return JSON with fields:
- "fixed_code": the full corrected code (hidden from the student).
- "summary": a short Markdown description of what is wrong, without giving away the corrected code.`;

/** buggy_code_v2_2 + debug_context_v2_1 → fix_prompt_v2_1 (record) */
export const composeFixPrompt = (p: { code: string; context: string }) =>
  JSON.stringify({ buggy_code: p.code, what_the_student_says: p.context || '(no description)' }, null, 2);

export const TASK_FIX_EXPLAIN_V2 = `You receive a student's buggy C code as a numbered listing. Lines that must change carry a marker such as
"//@modified", "//@removed" or "//@missing_after". You also receive the hidden corrected code and a summary of the bug.
Return JSON with one field "annotated_code": the same numbered listing, where you append "  //${EXPLAIN_MARKER} <hint>" to every marked line.
Each hint explains what is wrong on or after that line and nudges the student toward the fix WITHOUT writing the corrected code.`;

/** annotated_buggy_code_v2_1 + hidden_fixed_code_v2_1 + fix_summary_v2_1 → prompt for model_2 expand */
export const composeFixExplainPrompt = (p: { annotated: string; fixed: string; summary: string }) =>
  `Annotated buggy code:\n${p.annotated}\n\nHidden corrected code:\n${p.fixed}\n\nBug summary:\n${p.summary}`;

export const TASK_FOLLOWUP_V2 = `Continue a tutoring conversation about C programming. Answer the student's follow-up question in Markdown,
building on the earlier answers. Do not provide complete solution code.`;

/** general_thread_v2 + followup_question → followup_prompt (record) */
export const composeFollowupPrompt = (thread: Thread, question: string) =>
  JSON.stringify({ conversation_so_far: threadAsText(thread), followup_question: question }, null, 2);

// ================= v1 (model_1) =================

export const TASK_GENERAL_V1 = `Answer a student's question about C programming in Markdown.
Wrap every important C concept, keyword or library function you mention in double square brackets, e.g. [[pointer]], [[malloc]].
Mark between 3 and 8 distinct terms. Do not give complete solution code.`;

export const composeGeneralPromptV1 = (question: string) => `Student question:\n${question}`;

export const TASK_CONTEXT_V1 = `A student asks a question about their own C code. Answer helpfully in Markdown, referring to their code.
Do not rewrite their code for them.`;

export const TASK_WRITE_V1 = `A student describes a C program they must write. Decompose it into subgoals and write high-level pseudocode.
Return JSON with fields:
- "subgoals": an ordered list of short subgoal descriptions.
- "pseudocode": plain-English pseudocode (no C syntax) covering all subgoals.`;

export const TASK_EXPLAIN_V1 = `Explain a student's C code. You receive the code as a numbered listing "N | code".
Return JSON with fields:
- "summary": 2-4 sentences summarizing what the code does.
- "explained_code": the same numbered listing with "  //${EXPLAIN_MARKER} <explanation>" appended to each line that deserves an explanation.`;

export const TASK_FIX_V1 = `A student's C code has a bug. Determine the fix.
Return JSON with fields:
- "fixed_code": the full corrected code (used internally, never shown).
- "suggestions": 1-4 short natural-language suggestions telling the student what to change and why, without writing code.`;

export const TASK_KEYWORD_EXAMPLE_V1 = `Give a C code example for a concept or function a student clicked on.
Return JSON with fields "code" (the C example) and "explanation" (Markdown explaining the example).`;

/** selected_example_keyword_1 + example_request_1 → example_prompt_1 */
export const composeExamplePrompt = (keyword: string, request: ExampleRequest) =>
  `Concept: ${keyword}\nKind of example: ${
    request === 'minimal' ? 'the smallest possible example that shows the concept' : 'a realistic example as it would appear in a small program'
  }`;

export const TASK_KEYWORD_DOCS_V1 = `Write documentation for a C concept or library function a student clicked on, in Markdown.`;

/** selected_documentation_keyword_1 + documentation_request_1 → documentation_prompt_1 */
export const composeDocumentationPrompt = (keyword: string, request: DocumentationRequest) =>
  `Topic: ${keyword}\nLength: ${
    request === 'summary' ? 'a short summary (3-5 sentences)' : 'full reference documentation with signature/syntax, behavior, return values, pitfalls'
  }`;

export const TASK_KEYWORD_QUESTION_V1 = `Answer a student's question about a specific C concept or function, in Markdown. Do not give complete solution code.`;

/** selected_question_keyword_1 + keyword_question_1 → keyword_question_prompt_1 (record) */
export const composeKeywordQuestionPrompt = (keyword: string, question: string) =>
  JSON.stringify({ concept: keyword, question }, null, 2);
