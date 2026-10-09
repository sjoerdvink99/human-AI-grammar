import type { Edge, Node } from '@xyflow/react';

/** Status of a generative (`~`) step attached to a node. */
export type GenStatus = 'loading' | 'error' | 'done';

/** semantic_level / manual_semantic_level (selection categorical). */
export type SemanticLevel = 'full' | 'lines' | 'summary' | 'keywords';
export type ManualSemanticLevel = 'auto' | SemanticLevel;

/** The generative operation that produced a node, kept so it can be retried or regenerated. */
export type GenOp = 'explain' | 'explain-extracted' | 'questions' | 'subtopics';
export interface GenRequest {
  op: GenOp;
  text: string;
  sourceNodeId?: string;
}

/** Abstractions of one response (process 7): line_summaries*, summary, keywords*. */
export interface Abstractions {
  paragraphs: string[];
  lineSummaries: string[];
  summary: string;
  keywords: string[];
}

/** One prompt/response exchange. The first turn is response_1, later turns are followup_response_1. */
export interface Turn {
  prompt: string;
  response: string;
  status: GenStatus;
  error?: string;
  abstractions?: Abstractions;
  abstractionStatus?: GenStatus;
}

interface Common {
  /** Set after a semantic dive: the node is a portal to this child canvas. */
  portalTo?: string;
  status?: GenStatus;
  error?: string;
  gen?: GenRequest;
  [key: string]: unknown;
}

/** node_text / extracted_text / explanation / subtopic terms. */
export interface TextNodeData extends Common {
  text: string;
  origin: 'user' | 'extracted' | 'explanation' | 'subtopic' | 'topic' | 'pending';
  editing?: boolean;
}

/** A conversation started by Prompt (process 2) and extended by follow-ups (process 6). */
export interface ResponseNodeData extends Common {
  turns: Turn[];
  level: ManualSemanticLevel;
}

/** questions_1* */
export interface QuestionsNodeData extends Common {
  questions: string[];
  about: string;
}

export interface GroupNodeData {
  label: string;
  [key: string]: unknown;
}

export type TextNode = Node<TextNodeData, 'text'>;
export type ResponseNode = Node<ResponseNodeData, 'response'>;
export type QuestionsNode = Node<QuestionsNodeData, 'questions'>;
export type GroupNode = Node<GroupNodeData, 'group'>;
export type AppNode = TextNode | ResponseNode | QuestionsNode | GroupNode;

/** canvas_N (artifact graph) — one canvas in the hierarchy. canvas_layout lives in node positions. */
export interface Canvas {
  id: string;
  /** canvas_topic (label language) */
  topic: string;
  topicStatus?: GenStatus;
  /** hierarchy (artifact graph) is encoded as parent links between canvases. */
  parentId: string | null;
  nodes: AppNode[];
  edges: Edge[];
  createdAt: number;
}

/** copied_subgraph (artifact graph) */
export interface Clipboard {
  nodes: AppNode[];
  edges: Edge[];
}
