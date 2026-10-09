// Representations from design.json. Names follow identifiers without their version suffix.

/** An idea in the object-function-behavior-structure format (record medium). */
export interface OFBS {
  object: string;
  function: string;
  behavior: string;
  structure: string;
}

export const OFBS_FIELDS: (keyof OFBS)[] = ['object', 'function', 'behavior', 'structure'];

export type IdeaOrigin = 'ai' | 'human';
/** initial_ideas / standalone_*_idea / derived_*_idea */
export type IdeaKind = 'initial' | 'standalone' | 'derived';

export interface Idea extends OFBS {
  id: string;
  /** creation order, 1-based (used by overview_view) */
  order: number;
  origin: IdeaOrigin;
  kind: IdeaKind;
  createdAt: string;
  x: number;
  y: number;
}

/** A weighted, directed derivation edge source -> target. */
export interface Edge {
  source: string;
  target: string;
  /** analogical distance 0 (near) .. 1 (far) */
  distance: number;
  /** 'target' = target_distance chosen by the designer (process 4), 'computed' = computed_distance (process 5) */
  distanceKind: 'target' | 'computed';
}

/** idea_map: a graph of all ideas linked by weighted derivation edges */
export interface IdeaMap {
  ideas: Idea[];
  edges: Edge[];
}

/** final_solution, versioned: final_solution_1 comes from chosen_idea, later versions from human modify */
export interface FinalSolution extends OFBS {
  version: number;
  sourceIdeaId: string;
  notes: string;
  savedAt: string;
}

export interface Session {
  design_task: string | null;
  idea_map: IdeaMap;
  /** all versions of final_solution, oldest first */
  final_solution: FinalSolution[];
}

export function isOFBS(v: unknown): v is OFBS {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  return OFBS_FIELDS.every((f) => typeof o[f] === 'string' && (o[f] as string).trim().length > 0);
}
