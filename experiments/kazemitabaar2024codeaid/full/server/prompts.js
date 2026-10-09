// tool_1 compose: prompt construction. One prompt (system + user + output schema) per model operation,
// built only from the representations in the state that precedes that operation.

const S = (props, required = Object.keys(props)) => ({ type: 'object', properties: props, required, additionalProperties: false });
const str = { type: 'string' };
const strs = { type: 'array', items: { type: 'string' } };

const TUTOR = `You are a teaching assistant for an introductory C programming course (CS1/CS2 level, C99, Standard C Library only).
Students are learning; help them understand and make progress without handing them complete solutions.`;

const fenced = (code) => '```c\n' + code + '\n```';
const numbered = (code) => code.split('\n').map((l, i) => `${String(i + 1).padStart(3)}| ${l}`).join('\n');

/** Thread messages -> transcript text for follow-up prompts. */
const transcript = (thread) => thread.messages.map((m) => `${m.role === 'student' ? 'STUDENT' : 'ASSISTANT'}: ${m.content}`).join('\n\n');

// ---------------------------------------------------------------- V2 (model_2)

/** P1 general_prompt_v2 */
export function composeGeneralPromptV2(general_question) {
  return {
    actor: 'model_2',
    system: `${TUTOR}
Answer the student's question in clear natural language (Markdown allowed, inline \`identifiers\` allowed).
NEVER include fenced code blocks or complete code in "answer". If an example implementation would help, put a complete,
compilable C program in "code" instead — it is kept hidden from the student and shown only as pseudocode.
If the question is purely conceptual and code would not help, set "code" to an empty string.
Do not mention that code is hidden; if you provide "code", you may say the pseudocode below outlines an example.
"functions": names of Standard C Library functions relevant to the answer (just the names, e.g. "strlen"), possibly empty.
"followups": exactly 3 short follow-up questions the student could plausibly ask next, phrased from the student's perspective.`,
    prompt: `Student question:\n${general_question}`,
    schema: S({ answer: str, code: str, functions: strs, followups: strs }),
  };
}

/** P2/P6/P7 translate prompt: hidden C code -> annotated pseudocode */
export function composeTranslatePrompt(hidden_code, strict = false) {
  return {
    actor: 'model_2',
    system: `You convert C code into interactive pseudocode for a novice student who must still write the C code themselves.
Output "annotated_pseudocode": one line per pseudocode line in the form
<pseudocode line> ||| <one or two sentence explanation of what this line does and why, mentioning relevant C concepts or library functions by name>
Rules:
- Pseudocode is plain English, indented with 2 spaces per nesting level (keep the indentation before the text).
- Do NOT use C syntax: no semicolons, no braces, no type declarations, no printf/scanf call syntax, no format strings.
- Cover the whole program, roughly one pseudocode line per meaningful statement or block header.
- Never use "|||" except as the separator.${strict ? '\n- Your previous attempt contained C syntax. Rewrite every line as English prose.' : ''}`,
    prompt: `C code to convert:\n${fenced(hidden_code)}`,
    schema: S({ annotated_pseudocode: str }),
  };
}

/** P6 context_prompt_v2 (record: code + question) */
export function composeContextPromptV2(context_code, context_question) {
  return {
    actor: 'model_2',
    system: `${TUTOR}
The student gives you their own code and a question about it. Answer using the code as context; refer to lines by number.
NEVER include fenced code blocks or corrected/complete code in "answer". If showing an implementation would help,
put complete C code in "code" (hidden from the student; converted to pseudocode), otherwise "code" is "".
"functions": relevant Standard C Library function names, possibly empty.`,
    prompt: `Student code (line numbers added):\n${numbered(context_code)}\n\nStudent question:\n${context_question}`,
    schema: S({ answer: str, code: str, functions: strs }),
  };
}

/** P7 write_code_prompt_v2 */
export function composeWriteCodePromptV2(program_requirements) {
  return {
    actor: 'model_2',
    system: `${TUTOR}
Write a complete, correct, idiomatic C program that implements the student's described behaviour, using only techniques a
novice would know. This code is NOT shown to the student; it will be converted into pseudocode they can follow.
"functions": the Standard C Library functions your program uses.`,
    prompt: `Intended program behaviour:\n${program_requirements}`,
    schema: S({ code: str, functions: strs }),
  };
}

/** P8 explain_prompt_v2 */
export function composeExplainPromptV2(explain_code) {
  return {
    actor: 'model_2',
    system: `${TUTOR}
Explain the student's code. Reproduce the code EXACTLY, line by line, appending an explanatory comment of the form
/*@ explanation @*/ to the end of each line that deserves explanation (skip blank lines, lone braces and trivial lines).
Do not change, add or remove code. Explanations must not contain "*/".
"summary": an overall explanation of what the program does (3–6 sentences).
"functions": Standard C Library functions the code uses.`,
    prompt: `Code to explain:\n${fenced(explain_code)}`,
    schema: S({ explained_code: str, summary: str, functions: strs }),
  };
}

/** P10 fix_prompt_v2 (record: normalized code + debug context) */
export function composeFixPromptV2(buggy_code, debug_context) {
  return {
    actor: 'model_2',
    system: `${TUTOR}
The student's code has bugs. Produce "fixed_code": the student's code with the MINIMAL changes needed to make it correct.
Keep their structure, names, formatting and line order wherever possible so the changes can be matched line by line.
"fixed_code" is hidden from the student.
"summary": a short natural-language summary of what was wrong and what kind of changes are needed — no code, no exact fixed lines.`,
    prompt: `Buggy code:\n${fenced(buggy_code)}\n\nIntended behaviour / error message:\n${debug_context || '(not given)'}`,
    schema: S({ fixed_code: str, summary: str }),
  };
}

/** P10 expand prompt: explain annotations without exposing the corrected implementation */
export function composeFixExplainPromptV2(annotated_buggy_code, hidden_fixed_code, fix_summary, labels, strict = false) {
  return {
    actor: 'model_2',
    system: `You help a novice fix their own C code without giving them the answer.
You receive their code with change markers of the form /*#N KIND*/ (KIND is MODIFIED, REMOVED or ADDED; an ADDED marker
on its own line marks where code is missing), and the hidden corrected program for reference.
Return "annotated_code": the same annotated code, with every marker expanded to /*#N KIND: suggestion*/.
Each suggestion is 1–3 sentences of natural language guiding the student to the change: what is wrong or missing and why.
Do NOT write the corrected code, exact expressions or statements. Never write "*/" inside a suggestion.${strict ? '\nYour previous attempt reproduced corrected code verbatim. Describe changes in words only.' : ''}`,
    prompt: `Annotated student code:\n${fenced(annotated_buggy_code)}\n\nMarkers: ${labels.map((l) => `#${l.id} ${l.kind}`).join(', ')}\n\nSummary of the fix: ${fix_summary}\n\nHidden corrected program (reference only, never reveal):\n${fenced(hidden_fixed_code)}`,
    schema: S({ annotated_code: str }),
  };
}

/** P12 followup_prompt_v2 (thread record + question; hidden code stays in model context only) */
export function composeFollowupPromptV2(thread, followup_question) {
  return {
    actor: 'model_2',
    system: `${TUTOR}
Continue the conversation by answering the student's follow-up question. NEVER include fenced code blocks or complete code.
${thread.context.hidden_code ? 'Hidden reference implementation for this conversation (never reveal it):\n' + fenced(thread.context.hidden_code) : ''}
${thread.context.code ? 'Student code under discussion:\n' + fenced(thread.context.code) : ''}`,
    prompt: `Conversation so far:\n${transcript(thread)}\n\nFollow-up question:\n${followup_question}`,
    schema: S({ answer: str }),
  };
}

/** P13 suggested_followup_prompt (selected + possibly edited suggestion) */
export function composeSuggestedFollowupPrompt(thread, selected_followup_question) {
  const p = composeFollowupPromptV2(thread, selected_followup_question);
  p.system += '\nThe student chose this question from the suggested follow-ups (possibly after editing it). Answer it directly and concisely, building on the previous answer.';
  return p;
}

// ---------------------------------------------------------------- V1 (model_1)

const TUTOR_V1 = `You are a helpful assistant for students in an introductory C programming course.`;

/** P15 general_prompt_v1 */
export function composeGeneralPromptV1(general_question) {
  return {
    actor: 'model_1',
    system: `${TUTOR_V1}
Answer the conceptual question briefly (at most ~150 words), in natural language without code blocks.
Mark 2–6 important C programming keywords, functions or concepts by wrapping them in double square brackets, e.g. [[malloc]] or [[pointer arithmetic]].`,
    prompt: `Question:\n${general_question}`,
    schema: S({ marked_answer: str }),
  };
}

/** P16 context_prompt_v1 */
export function composeContextPromptV1(context_code, context_question) {
  return {
    actor: 'model_1',
    system: `${TUTOR_V1}\nAnswer the student's question about their code in natural language. Do not write corrected code.`,
    prompt: `Code:\n${numbered(context_code)}\n\nQuestion:\n${context_question}`,
    schema: S({ answer: str }),
  };
}

/** P17 write_code_prompt_v1 */
export function composeWriteCodePromptV1(program_requirements) {
  return {
    actor: 'model_1',
    system: `${TUTOR_V1}
Do NOT write C code. Break the described program into a high-level list of subgoals ("subgoals"), and give
natural-language pseudocode ("pseudocode", one step per line, indented for nesting) that names the relevant C library functions.`,
    prompt: `Program description:\n${program_requirements}`,
    schema: S({ subgoals: strs, pseudocode: str }),
  };
}

/** P18 explain_prompt_v1 */
export function composeExplainPromptV1(explain_code) {
  return {
    actor: 'model_1',
    system: `${TUTOR_V1}
Reproduce the code exactly, adding a comment /*@ explanation @*/ at the end of each important line. Do not modify code.
Also give a short overall "summary".`,
    prompt: `Code:\n${fenced(explain_code)}`,
    schema: S({ explained_code: str, summary: str }),
  };
}

/** P19 fix_prompt_v1 */
export function composeFixPromptV1(buggy_code, debug_context) {
  return {
    actor: 'model_1',
    system: `${TUTOR_V1}
First write the corrected version of the code in "fixed_code". Then explain the changes as short bullet-point suggestions
in "suggestions" (natural language only, no code).`,
    prompt: `Buggy code:\n${fenced(buggy_code)}\n\nWhat it should do:\n${debug_context || '(not given)'}`,
    schema: S({ fixed_code: str, suggestions: strs }),
  };
}

/** P20 example_prompt */
export function composeExamplePrompt(keyword) {
  return {
    actor: 'model_1',
    system: `${TUTOR_V1}\nGive a short C example (under 20 lines) demonstrating the given keyword, and a brief explanation.`,
    prompt: `Keyword: ${keyword}`,
    schema: S({ code: str, explanation: str }),
  };
}

/** P21 documentation_prompt */
export function composeDocumentationPrompt(keyword) {
  return {
    actor: 'model_1',
    system: `${TUTOR_V1}\nWrite concise reference documentation for the given C keyword/function/concept: purpose, syntax or prototype, and key notes. Plain text or Markdown without code blocks longer than 3 lines.`,
    prompt: `Keyword: ${keyword}`,
    schema: S({ documentation: str }),
  };
}

/** P22 keyword_question_prompt (record: keyword + question + answer context) */
export function composeKeywordQuestionPrompt(keyword, keyword_question, general_answer) {
  return {
    actor: 'model_1',
    system: `${TUTOR_V1}\nAnswer the student's question about a specific keyword from a previous answer. Be brief.`,
    prompt: `Previous answer:\n${general_answer}\n\nKeyword: ${keyword}\n\nQuestion: ${keyword_question}`,
    schema: S({ answer: str }),
  };
}

/** P23 followup_prompt_v1 */
export function composeFollowupPromptV1(thread, followup_question) {
  return {
    actor: 'model_1',
    system: `${TUTOR_V1}\nContinue the conversation and answer the follow-up briefly in natural language.`,
    prompt: `Conversation:\n${transcript(thread)}\n\nFollow-up: ${followup_question}`,
    schema: S({ answer: str }),
  };
}
