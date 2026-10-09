// Typed representations shared by server and client.
// Names follow the design identifiers without their version suffix.

export type Version = 'v1' | 'v2';
export type Mode = 'general' | 'context' | 'write' | 'explain' | 'fix';

/** One line of pseudocode or code with the explanation attached to it (…_explanations record). */
export interface LineExplanation {
  line: number; // 0-based line index
  text: string; // the line as displayed
  explanation: string; // empty when the line has no explanation
}

/** Entry of c_documentation_database / general_function_documentations. */
export interface CDoc {
  name: string;
  header: string;
  signature: string;
  description: string;
  returns: string;
  example?: string;
}

/** One turn of general_thread (question + answer). */
export interface ThreadTurn {
  question: string;
  answer: string;
  kind: 'initial' | 'followup' | 'suggested_followup';
}

/** general_thread_v1 / general_thread_v2 — an artifact record. */
export interface Thread {
  id: string;
  version: number; // general_thread_v2_1 → _2 bumps this
  system: Version;
  turns: ThreadTurn[];
}

// ---- v2 results ---------------------------------------------------------

export interface PseudocodeResult {
  pseudocode: string; // *_pseudocode
  explanations: LineExplanation[]; // *_pseudocode_explanations
}

export interface GeneralV2Result {
  thread: Thread; // general_thread_v2_1
  functionNames: string[]; // general_function_names_v2_1
  followupSuggestions: string[]; // general_followup_suggestions_v2_1
  hasHiddenCode: boolean; // general_hidden_code_v2_1 stays on the server
  codeToken?: string; // opaque handle to the hidden code for process 2
}

export interface ContextV2Result extends PseudocodeResult {
  answer: string;
  functionNames: string[];
}

export interface WriteV2Result extends PseudocodeResult {
  functionNames: string[];
}

export interface ExplainResult {
  code: string; // explain_code
  summary: string; // code_summary
  lineExplanations: LineExplanation[]; // code_line_explanations
  functionNames: string[]; // explain_function_names (v2 only, [] in v1)
}

export const CHANGE_LABELS = ['unchanged', 'modified', 'removed', 'missing_after'] as const;
export type ChangeLabel = (typeof CHANGE_LABELS)[number];

export interface FixV2Result {
  annotatedCode: string; // annotated_buggy_code_v2_2 rendered without markers
  summary: string; // fix_summary
  labels: ChangeLabel[]; // code_change_labels, one per buggy line
  lineExplanations: LineExplanation[]; // line_fix_explanations
}

// ---- v1 results ---------------------------------------------------------

export interface GeneralV1Result {
  thread: Thread; // general_thread_v1_1
  answer: string; // general_answer_v1_1
  keywords: string[]; // general_keywords_v1_1
}

export interface WriteV1Result {
  subgoals: string[]; // program_subgoals_v1_1
  pseudocode: string; // write_pseudocode_v1_1
}

export interface FixV1Result {
  suggestions: string[]; // fix_suggestions_v1_1
}

export const EXAMPLE_REQUESTS = ['minimal', 'realistic'] as const; // example_request_1
export type ExampleRequest = (typeof EXAMPLE_REQUESTS)[number];
export const DOCUMENTATION_REQUESTS = ['summary', 'full'] as const; // documentation_request_1
export type DocumentationRequest = (typeof DOCUMENTATION_REQUESTS)[number];

export interface KeywordExampleResult {
  code: string; // keyword_example_code_1
  explanation: string; // keyword_example_explanation_1
}

/** usefulness_feedback_1 — evaluation record */
export interface UsefulnessFeedback {
  threadId: string;
  turnIndex: number;
  rating: 'helpful' | 'not_helpful';
  comment: string;
}
