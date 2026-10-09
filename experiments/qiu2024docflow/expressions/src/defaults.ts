import type { Edge, Node } from '@xyflow/react';
import type { NodeKind, PipelineNodeData, SettingsByKind } from './types';

export const DEFAULT_AXES = [
  'politics and government',
  'economy, prices and money',
  'jobs, work and labour',
  'business and companies',
  'science and research',
  'technology and software',
  'energy and electricity',
  'climate, weather and environment',
  'nature, water and wildlife',
  'agriculture and farming',
  'food and eating',
  'health and medicine',
  'mental health and wellbeing',
  'education and children',
  'housing and cities',
  'transport and mobility',
  'sport and exercise',
  'culture, arts and leisure',
  'crime, safety and risk',
  'privacy and data',
  'law and regulation',
  'social inequality and poverty',
  'conflict, protest and strikes',
  'positive or hopeful news',
];

export const KIND_INFO: Record<NodeKind, { title: string; design: string; color: string; inputs: NodeKind[] }> = {
  corpus: { title: 'Corpus', design: 'corpus_1', color: '#64748b', inputs: [] },
  embed: { title: 'Embed documents', design: 'P1 · model_1 translate', color: '#7c3aed', inputs: ['corpus'] },
  search: { title: 'Semantic search', design: 'P2 · question → retrieved docs', color: '#2563eb', inputs: ['embed'] },
  threshold: { title: 'Relevance threshold', design: 'P3 · threshold chart', color: '#0891b2', inputs: ['search'] },
  keyword: { title: 'Keyword search', design: 'P4 · keyword match', color: '#0d9488', inputs: ['corpus'] },
  categorize: { title: 'Categorize', design: 'P5 · question → categories', color: '#d97706', inputs: ['search', 'threshold'] },
  refine: { title: 'Refine categories', design: 'P6 · nested categories', color: '#ea580c', inputs: ['categorize'] },
  map: { title: 'Document map', design: 'P7 · map + lasso', color: '#16a34a', inputs: ['embed'] },
  flow: { title: 'Category flow', design: 'P8 · flow diagram', color: '#db2777', inputs: ['refine'] },
};

export function defaultSettings<K extends NodeKind>(kind: K): SettingsByKind[K] {
  const all: SettingsByKind = {
    corpus: {},
    embed: { axes: DEFAULT_AXES, batchSize: 15 },
    search: { question: '', topK: 20, minScore: 0 },
    threshold: { threshold: 0.5 },
    keyword: { keyword: '', caseSensitive: false, wholeWord: false },
    categorize: { question: '', k: 'auto', maxWords: 5, facets: 12 },
    refine: { chosen: [], question: '', topK: 15, k: 'auto', maxWords: 5, facets: 12 },
    map: { nNeighbors: 12, minDist: 0.1, colorBy: '' },
    flow: { includeRoot: false, showUnselected: true, showNotRetrieved: true, minLink: 1 },
  };
  return structuredClone(all[kind]);
}

let counter = 0;
export function newNodeId(kind: NodeKind) {
  counter++;
  return `${kind}-${Date.now().toString(36)}-${counter}`;
}

export function makeNode(kind: NodeKind, x: number, y: number, id = newNodeId(kind)): Node<PipelineNodeData> {
  return { id, type: 'pipeline', position: { x, y }, data: { kind, settings: defaultSettings(kind) } };
}

/** A starter pipeline wiring every node kind, offered via "Starter pipeline" (the user can also compose from scratch). */
export function starterPipeline(): { nodes: Node<PipelineNodeData>[]; edges: Edge[] } {
  const n = {
    corpus: makeNode('corpus', 0, 160, 'corpus'),
    embed: makeNode('embed', 230, 80, 'embed'),
    keyword: makeNode('keyword', 230, 300, 'keyword'),
    search: makeNode('search', 460, 40, 'search'),
    map: makeNode('map', 460, 200, 'map'),
    threshold: makeNode('threshold', 690, -40, 'threshold'),
    categorize: makeNode('categorize', 690, 100, 'categorize'),
    refine: makeNode('refine', 920, 100, 'refine'),
    flow: makeNode('flow', 1150, 100, 'flow'),
  };
  const e = (s: string, t: string): Edge => ({ id: `${s}->${t}`, source: s, target: t });
  return {
    nodes: Object.values(n),
    edges: [
      e('corpus', 'embed'),
      e('corpus', 'keyword'),
      e('embed', 'search'),
      e('embed', 'map'),
      e('search', 'threshold'),
      e('search', 'categorize'),
      e('categorize', 'refine'),
      e('refine', 'flow'),
    ],
  };
}
