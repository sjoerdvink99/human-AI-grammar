import type {
  ExecutionTrace,
  InteractionProgram,
  ProgramEdge,
  ProgramNode,
  SceneRecording,
  TraceEvent,
} from '../types';

export const eventKey = (e: Pick<TraceEvent, 'actor' | 'action' | 'arg'>) => `${e.actor}.${e.action}(${e.arg})`;

/**
 * [tool_4 translate] scene_recordings_2 -> execution_traces_1
 * Turns a scene table into an ordered event program. Moves that end where the
 * figurine already stood are dropped as noise.
 */
export function toExecutionTrace(rec: SceneRecording, startRegions?: Record<'human' | 'robot', string>): ExecutionTrace {
  const pos: Record<string, string | undefined> = { ...(startRegions ?? {}) };
  const events: TraceEvent[] = [];
  for (const row of [...rec.rows].sort((a, b) => a.t - b.t)) {
    if (row.kind === 'move') {
      if (pos[row.actor] === row.value) continue;
      pos[row.actor] = row.value;
      events.push({ actor: row.actor, action: 'move', arg: row.value, path: row.path });
    } else if (row.kind === 'gesture') {
      events.push({ actor: row.actor, action: 'gesture', arg: row.value });
    } else {
      events.push({ actor: row.actor, action: 'say', arg: row.value, text: row.text });
    }
  }
  const source = events
    .map((e) => eventKey(e) + (e.action === 'say' && e.text ? `  # "${e.text.replace(/"/g, "'")}"` : ''))
    .join('\n');
  return { recordingId: rec.id, name: rec.name, events, source };
}

interface TrieNode {
  id: number;
  final: boolean;
  children: Map<string, { node: TrieNode; event: TraceEvent; support: number; examples: string[] }>;
}

/**
 * [tool_4 compose] execution_traces_1 -> interaction_program_1
 * Builds a prefix tree over all traces (shared beginnings become one path,
 * divergences become branches) and merges states with identical futures, so
 * scenes that diverge and re-converge share their common ending.
 */
export function composeProgram(traces: ExecutionTrace[]): InteractionProgram {
  let next = 0;
  const mk = (): TrieNode => ({ id: next++, final: false, children: new Map() });
  const root = mk();
  for (const tr of traces) {
    let n = root;
    for (const e of tr.events) {
      const k = eventKey(e);
      let c = n.children.get(k);
      if (!c) {
        c = { node: mk(), event: e, support: 0, examples: [] };
        n.children.set(k, c);
      }
      c.support++;
      if (e.text && !c.examples.includes(e.text)) c.examples.push(e.text);
      n = c.node;
    }
    n.final = true;
  }

  // signature-based merge of equivalent subtrees
  const sigOf = new Map<TrieNode, string>();
  const sig = (n: TrieNode): string => {
    const cached = sigOf.get(n);
    if (cached !== undefined) return cached;
    const parts = [...n.children.entries()].map(([k, c]) => `${k}>${sig(c.node)}`).sort();
    const s = `${n.final ? 'F' : 'N'}[${parts.join('|')}]`;
    sigOf.set(n, s);
    return s;
  };
  sig(root);

  const idForSig = new Map<string, string>();
  const nodes: ProgramNode[] = [];
  const edgeMap = new Map<string, ProgramEdge>();
  const queue: TrieNode[] = [root];
  const nodeId = (n: TrieNode) => {
    const s = sigOf.get(n)!;
    let id = idForSig.get(s);
    if (!id) {
      id = `S${idForSig.size}`;
      idForSig.set(s, id);
      nodes.push({ id, initial: n === root, final: n.final });
    }
    return id;
  };
  nodeId(root);
  while (queue.length) {
    const n = queue.shift()!;
    const from = nodeId(n);
    for (const [k, c] of n.children) {
      const to = nodeId(c.node);
      const eid = `${from}-${k}-${to}`;
      const ex = edgeMap.get(eid);
      if (ex) {
        ex.support += c.support;
        for (const t of c.examples) if (!ex.examples.includes(t)) ex.examples.push(t);
      } else {
        edgeMap.set(eid, { id: eid, from, to, event: c.event, key: k, support: c.support, examples: [...c.examples] });
      }
      queue.push(c.node);
    }
  }
  // every trie node is visited once; trie nodes merged into one state add their support to shared edges
  const edges = [...edgeMap.values()];
  const warnings: string[] = [];
  for (const n of nodes) {
    const out = edges.filter((e) => e.from === n.id);
    const robot = out.filter((e) => e.event.actor === 'robot');
    if (robot.length > 1)
      warnings.push(
        `${n.id}: the robot does different things in different scenes (${robot.map((e) => e.key).join(', ')}); ` +
          `the most frequent one is used when running.`,
      );
    if (robot.length && out.length > robot.length)
      warnings.push(`${n.id}: the robot acts in one scene but waits for the human in another; it waits 4 s for the human before acting.`);
  }
  return { nodes, edges, warnings };
}
