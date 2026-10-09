/** r1 node kinds. prompt/note come from humans; the rest from model or tool steps. */
export type NodeKind = 'note' | 'prompt' | 'response' | 'concept' | 'subtopic' | 'question' | 'topic';

/** r18* + r19 + r20* — the alternative detail levels of an answer (r5), produced by P7 */
export interface ZoomLevels {
  keywords: string[];
  summary: string;
  points: string[];
}

/** r22 / r24 — the detail levels of an answer, ordered from least to most detailed */
export type Level = 'keywords' | 'points' | 'summary' | 'full';
export const LEVELS: Level[] = ['keywords', 'points', 'summary', 'full'];

export interface CNode {
  id: string;
  kind: NodeKind;
  text: string;
  /** set while a generative step for this node is pending or failed */
  status?: 'pending' | 'error';
  error?: string;
  /** P7 output for answer (r5) nodes */
  levels?: ZoomLevels;
  levelsStatus?: 'pending' | 'error' | 'done';
  /** P9: per-node level override (r24); null follows the canvas slider (r21) */
  levelOverride?: Level | null;
  /** P15: node has been expanded into a child canvas */
  childCanvasId?: string;
  /** P2 answers: which process produced it ('answer' nodes get zoom levels) */
  origin?: 'answer' | 'elaborate' | 'subtopic' | 'question' | 'concept' | 'human' | 'extract' | 'dive' | 'copy';
}

export interface CEdge {
  id: string;
  source: string;
  target: string;
  label?: string;
}

export interface XY {
  x: number;
  y: number;
}

/** r1 / r36 / r41 / r45 / r47 / r49 / r51 — one canvas graph */
export interface Canvas {
  id: string;
  /** r32 when assigned by P14, or the topic the canvas was created for */
  title: string;
  nodes: CNode[];
  edges: CEdge[];
  /** r30 — node layout, kept apart from the graph content */
  positions: Record<string, XY>;
  /** r21 — canvas-wide detail slider, 0..3 */
  detail: number;
}

/** r33 — hierarchy of canvases */
export interface HNode {
  id: string; // canvas id
  parentId: string | null;
}

/** r15/r16 rounds of P6, kept per answer node so earlier rounds stay visible */
export interface ThreadTurn {
  q: string;
  a?: string;
  status?: 'pending' | 'error';
}
