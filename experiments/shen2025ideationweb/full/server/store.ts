// Session state (idea_map, design_task, final_solution versions) persisted to data/session.json.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { Edge, FinalSolution, Idea, IdeaKind, IdeaOrigin, OFBS, Session } from '../shared/types.ts';

const FILE = process.env.SESSION_FILE || path.resolve('data/session.json');

const empty = (): Session => ({ design_task: null, idea_map: { ideas: [], edges: [] }, final_solution: [] });

let session: Session = load();
/** Increases on reset so that generations started before a reset are discarded. */
let epoch = 0;

function load(): Session {
  try {
    return JSON.parse(fs.readFileSync(FILE, 'utf8')) as Session;
  } catch {
    return empty();
  }
}

function save() {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(session, null, 2));
}

export const getSession = () => session;
export const getEpoch = () => epoch;

export function reset() {
  session = empty();
  epoch++;
  save();
}

export function getIdea(id: string): Idea | undefined {
  return session.idea_map.ideas.find((i) => i.id === id);
}

function makeIdea(ofbs: OFBS, origin: IdeaOrigin, kind: IdeaKind, x: number, y: number): Idea {
  const order = session.idea_map.ideas.reduce((m, i) => Math.max(m, i.order), 0) + 1;
  return { id: crypto.randomUUID().slice(0, 8), order, origin, kind, createdAt: new Date().toISOString(), x, y, ...ofbs };
}

/** Process 1, final [tool_1 compose]: design_task + initial_ideas -> idea_map (four unconnected nodes). */
export function composeIdeaMap(designTask: string, ideas: OFBS[]) {
  session = empty();
  session.design_task = designTask;
  const cx = 0, cy = 0, r = 260;
  ideas.forEach((ofbs, k) => {
    const a = (Math.PI / 2) * k - Math.PI * 0.75;
    session.idea_map.ideas.push(makeIdea(ofbs, 'ai', 'initial', cx + r * Math.cos(a), cy + r * Math.sin(a)));
  });
  save();
}

/** [tool_1 modify]: add an idea (and optionally a weighted derivation edge) to idea_map. */
export function addIdea(
  ofbs: OFBS,
  origin: IdeaOrigin,
  pos: { x: number; y: number },
  link?: { source: string; distance: number; distanceKind: Edge['distanceKind'] },
): Idea {
  // layout only: nudge the new node down until it no longer covers an existing node
  let { x, y } = pos;
  while (session.idea_map.ideas.some((i) => Math.abs(i.x - x) < 200 && Math.abs(i.y - y) < 90)) y += 120;
  const idea = makeIdea(ofbs, origin, link ? 'derived' : 'standalone', x, y);
  session.idea_map.ideas.push(idea);
  if (link) session.idea_map.edges.push({ source: link.source, target: idea.id, distance: link.distance, distanceKind: link.distanceKind });
  save();
  return idea;
}

/** Layout only: node dragged on the canvas. */
export function moveIdea(id: string, x: number, y: number) {
  const idea = getIdea(id);
  if (!idea) return;
  idea.x = x;
  idea.y = y;
  save();
}

/** Process 8, [tool_1 extract]: chosen_idea -> final_solution_1. */
export function extractFinalSolution(chosenId: string): FinalSolution {
  const idea = getIdea(chosenId);
  if (!idea) throw new Error('unknown idea');
  const fs1: FinalSolution = {
    version: 1,
    sourceIdeaId: idea.id,
    object: idea.object,
    function: idea.function,
    behavior: idea.behavior,
    structure: idea.structure,
    notes: '',
    savedAt: new Date().toISOString(),
  };
  session.final_solution = [fs1];
  save();
  return fs1;
}

/** Process 9, [human modify]: final_solution_n -> final_solution_n+1 (earlier versions kept). */
export function saveFinalVersion(next: OFBS & { notes: string }): FinalSolution {
  const prev = session.final_solution.at(-1);
  if (!prev) throw new Error('no final solution chosen');
  const v: FinalSolution = {
    ...prev,
    object: next.object,
    function: next.function,
    behavior: next.behavior,
    structure: next.structure,
    notes: next.notes ?? '',
    version: prev.version + 1,
    savedAt: new Date().toISOString(),
  };
  session.final_solution.push(v);
  save();
  return v;
}
