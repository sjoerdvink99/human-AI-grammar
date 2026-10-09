// Types named after the design's representations (identifier without version).

/** reader_role: instruction categorical */
export const READER_ROLES = ['teacher', 'academic_reviewer', 'general_reader'] as const;
export type ReaderRole = (typeof READER_ROLES)[number];
export const READER_ROLE_NAMES: Record<ReaderRole, string> = {
  teacher: 'Teacher',
  academic_reviewer: 'Academic reviewer',
  general_reader: 'General reader',
};

/** feedback_labels: label categorical (fixed set, enforced in model_2 validation) */
export const FEEDBACK_LABELS = [
  'generation',
  'paraphrase',
  'polish',
  'expansion',
  'summary',
  'ideation',
  'critique',
  'other',
] as const;
export type FeedbackLabel = (typeof FEEDBACK_LABELS)[number];

/** encoding_labels: label categorical — which visual mark a trace gets */
export const MARK_TYPES = ['masking_tape', 'smudge', 'eraser_crumbs', 'residual_glue'] as const;
export type MarkType = (typeof MARK_TYPES)[number];

/** ai_output: artifact language — every generation is kept */
export interface AiOutput {
  id: string;
  text: string;
  createdAt: string;
  /** pending = shown to author; superseded = replaced by a regeneration; discarded = rejected; inserted = put in draft */
  status: 'pending' | 'superseded' | 'discarded' | 'inserted';
}

/** One prompt_1 -> model_1 generate round, with all of its ai_outputs */
export interface Interaction {
  id: string;
  /** prompt: instruction language */
  prompt: string;
  /** text selected in the draft when the prompt was sent (part of draft_1 given to model_1) */
  contextText: string;
  /** up to 60 characters of draft text before the cursor; used to place marks for never-inserted output */
  anchorBefore: string;
  createdAt: string;
  outputs: AiOutput[];
  /** rationale: artifact language (process 5) */
  rationale?: { text: string; updatedAt: string };
}

/** A passage of the draft that came from an AI output (found by tool_1 in the Lexical state) */
export interface Passage {
  interactionId: string;
  outputId: string;
  text: string;
  paragraph: number;
  start: number;
  end: number;
}

export interface Snapshot {
  version: number;
  at: string;
  words: number;
  /** interactionId -> current passage text at this version */
  passages: Record<string, string>;
}

/** editor_history: artifact graph */
export interface HistoryNode {
  id: string;
  kind: 'prompt' | 'ai_output' | 'passage' | 'passage_version';
  interactionId: string;
  text: string;
  status?: AiOutput['status'] | 'present' | 'removed';
  at?: string;
  /** passage only: 0..1 share of the original output that was changed by the human */
  changed?: number;
}
export interface HistoryEdge {
  from: string;
  to: string;
  kind: 'prompted' | 'regenerated' | 'inserted_as' | 'revised_to';
}
export interface EditorHistory {
  version: number;
  nodes: HistoryNode[];
  edges: HistoryEdge[];
  /** passages of the current draft, in document order */
  passages: Passage[];
  /** per paragraph plain text of draft_2 */
  paragraphs: string[];
  stats: { chars: number; aiChars: number; interactions: number; generations: number };
}

export interface DocumentRecord {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  /** draft: Lexical serialized editor state */
  editorState: unknown | null;
  plainText: string;
  interactions: Interaction[];
  snapshots: Snapshot[];
  history: EditorHistory | null;
  /** cache of model_2 labels keyed by content hash of (prompt, output) */
  labelCache: Record<string, FeedbackLabel>;
}

/** relevant_traces: one trace per interaction, filtered per reader_role */
export interface Trace {
  id: string; // = interaction id
  prompt: string;
  /** current passage, if the AI text is still in the draft */
  passage?: Passage;
  /** the output that was inserted, as originally generated */
  insertedOutput?: string;
  /** 0..1 share changed by the human after insertion */
  changed?: number;
  /** earlier generations replaced by a regeneration */
  earlierGenerations: string[];
  /** generations explicitly discarded, or inserted and later deleted */
  discarded: string[];
  /** distinct human-revised versions of the passage over time (oldest first) */
  passageVersions: string[];
  anchorBefore: string;
  rationale?: string;
}

export interface Mark {
  id: string;
  type: MarkType;
  traceId: string;
  /** masking_tape: number of stacked layers */
  layers?: number;
  /** smudge: 0..1 */
  intensity?: number;
}

/** process_schema: artifact graph — nested description of all marks to draw */
export interface ProcessSchema {
  docId: string;
  title: string;
  role: ReaderRole;
  version: number;
  generatedAt: string;
  summary: {
    aiShare: number;
    tracesShown: number;
    prompts: number;
    discarded: number;
    labelCounts: Partial<Record<FeedbackLabel, number>>;
  };
  paragraphs: {
    index: number;
    segments: { text: string; traceId?: string }[];
    /** marks anchored at a character offset in this paragraph (glue for never-inserted output) */
    anchors: { offset: number; traceId: string }[];
  }[];
  traces: Record<
    string,
    {
      id: string;
      prompt?: string;
      feedbackLabel?: FeedbackLabel;
      rationale?: string;
      originalOutput?: string;
      earlierGenerations: string[];
      discarded: string[];
      passageVersions: string[];
      marks: Mark[];
    }
  >;
  /** traces whose marks could not be anchored in the text */
  margin: string[];
}
