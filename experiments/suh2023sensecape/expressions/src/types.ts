import type { Edge, Node, Viewport } from '@xyflow/react';

/** Where a node's text came from (which process created it). */
export type Origin = 'user' | 'question' | 'subtopic' | 'explanation' | 'extracted';

/** semantic_level / manual_semantic_level (categorical). */
export type SemanticLevel = 'full' | 'lines' | 'summary' | 'keywords';
export type LevelMode = 'auto' | SemanticLevel;

/** line_summaries_1*, summary_1, keywords_1* — abstractions of one response (process 7). */
export type Abstractions = {
  status: 'loading' | 'ready' | 'error';
  lineSummaries?: string[];
  summary?: string;
  keywords?: string[];
  error?: string;
};

/** One prompt/response round. thread[0] is prompt_1/response_1; later rounds are followup_prompt/followup_response (process 6). */
export type Exchange = {
  id: string;
  prompt: string;
  answer?: string;
  status: 'loading' | 'ready' | 'error';
  error?: string;
  abstractions?: Abstractions;
};

export type NodeData = {
  /** node_text_1 (process 1) / generated item text */
  text: string;
  origin: Origin;
  thread: Exchange[];
  /** label of a running model step on this node, e.g. "Generating subtopics…" */
  busy?: string | null;
  error?: string | null;
  /** child_canvas created by "Dive in" (process 15) */
  childCanvasId?: string;
  /** for extracted nodes: the node the span came from (process 10/11) */
  sourceNodeId?: string;
};

export type CanvasNode = Node<NodeData, 'text'>;

/** canvas (artifact graph). The hierarchy (artifact graph) is the set of parentId links between canvases. */
export type Canvas = {
  id: string;
  /** canvas_topic_1 (label) or a human-given topic */
  topic: string;
  topicSource: 'user' | 'model' | 'none';
  topicBusy?: boolean;
  parentId: string | null;
  nodes: CanvasNode[];
  edges: Edge[];
  viewport?: Viewport;
  createdAt: number;
};

/** copied_subgraph_1 (process 21); positions are relative to the selection's top-left corner. */
export type Clipboard = { nodes: CanvasNode[]; edges: Edge[] };
