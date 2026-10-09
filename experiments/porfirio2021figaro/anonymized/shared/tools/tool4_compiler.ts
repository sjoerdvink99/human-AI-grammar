// tool_4: the rule compiler.
//   P4 translate  (r10_2 tables)* -> (r12 rule sets)*   translateTables
//   P4 compose    (r12 rule sets)* -> (r13 tour graph)  composeGraph  (built from the rule text only)
import { CATEGORIES, type Category, type GraphEdge, type GraphNode, type RoomTable, type RuleSet, type TourGraph } from '../types';

/** Lower number plays earlier within a room. */
export const PRIORITY: Record<Category, number> = { welcome: 0, safety: 1, directions: 2, exhibit: 3, ambient: 4 };

const quote = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

export function translateTables(tables: RoomTable[]): RuleSet[] {
  return tables.map((t) => {
    const lines = [`ROOM ${quote(t.room)}`];
    for (const r of t.rows) {
      lines.push(
        `  RULE ${r.zoneId} WHEN ENTER CIRCLE(${r.x}, ${r.y}, ${r.radius}) PLAY ${r.clipId || 'NONE'} CATEGORY ${r.category} PRIORITY ${PRIORITY[r.category]}`,
      );
    }
    lines.push('END');
    return { room: t.room, source: lines.join('\n') };
  });
}

export interface ParsedRule { room: string; zoneId: string; x: number; y: number; radius: number; clipId: string; category: Category; priority: number }

const RULE_RE = /^RULE\s+(\S+)\s+WHEN\s+ENTER\s+CIRCLE\(\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,\s*([\d.]+)\s*\)\s+PLAY\s+(\S+)\s+CATEGORY\s+(\w+)\s+PRIORITY\s+(\d+)$/;

export function parseRuleSet(rs: RuleSet): ParsedRule[] {
  const lines = rs.source.split('\n').map((l) => l.trim()).filter(Boolean);
  const head = lines[0]?.match(/^ROOM\s+"((?:[^"\\]|\\.)*)"$/);
  if (!head) throw new Error(`Rule set for ${rs.room}: missing ROOM header`);
  if (lines[lines.length - 1] !== 'END') throw new Error(`Rule set for ${rs.room}: missing END`);
  const room = head[1].replace(/\\(.)/g, '$1');
  return lines.slice(1, -1).map((l, i) => {
    const m = l.match(RULE_RE);
    if (!m) throw new Error(`Rule set for ${room}, line ${i + 2}: cannot parse "${l}"`);
    const category = m[6] as Category;
    if (!CATEGORIES.includes(category)) throw new Error(`Unknown category ${m[6]}`);
    return { room, zoneId: m[1], x: +m[2], y: +m[3], radius: +m[4], clipId: m[5] === 'NONE' ? '' : m[5], category, priority: +m[7] };
  });
}

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

/** Order rules within a room: by priority, ties broken by nearest-neighbour from the previous stop. */
function orderWithinRoom(rules: ParsedRule[], from?: { x: number; y: number }): ParsedRule[] {
  const rest = rules.slice();
  const out: ParsedRule[] = [];
  let pos = from;
  while (rest.length) {
    const minP = Math.min(...rest.map((r) => r.priority));
    const cands = rest.filter((r) => r.priority === minP);
    cands.sort((a, b) => (pos ? dist(pos, a) - dist(pos, b) : a.y - b.y || a.x - b.x));
    const pick = cands[0];
    out.push(pick);
    rest.splice(rest.indexOf(pick), 1);
    pos = pick;
  }
  return out;
}

export function composeGraph(ruleSets: RuleSet[]): TourGraph {
  const rooms = ruleSets.map((rs) => ({ room: rs.room, rules: parseRuleSet(rs) })).filter((r) => r.rules.length);
  if (!rooms.length) return { nodes: [], edges: [] };
  const centre = (rules: ParsedRule[]) => ({ x: rules.reduce((s, r) => s + r.x, 0) / rules.length, y: rules.reduce((s, r) => s + r.y, 0) / rules.length });

  // Tour starts in the room with the most-urgent rule (a welcome clip if present), then visits the nearest unvisited room.
  const remaining = rooms.slice();
  remaining.sort((a, b) => Math.min(...a.rules.map((r) => r.priority)) - Math.min(...b.rules.map((r) => r.priority)) || a.room.localeCompare(b.room));
  const ordered: ParsedRule[] = [];
  let pos: { x: number; y: number } | undefined;
  let first = true;
  while (remaining.length) {
    let idx = 0;
    if (!first && pos) {
      let best = Infinity;
      remaining.forEach((r, i) => {
        const d = dist(pos!, centre(r.rules));
        if (d < best) { best = d; idx = i; }
      });
    }
    first = false;
    const [room] = remaining.splice(idx, 1);
    const seq = orderWithinRoom(room.rules, pos);
    ordered.push(...seq);
    pos = seq[seq.length - 1];
  }

  const nodes: GraphNode[] = ordered.map((r, i) => ({
    id: `node_${r.zoneId}`, zoneId: r.zoneId, clipId: r.clipId, room: r.room, category: r.category, x: r.x, y: r.y, radius: r.radius, order: i,
  }));
  const edges: GraphEdge[] = [];
  for (let i = 0; i + 1 < nodes.length; i++) edges.push({ from: nodes[i].id, to: nodes[i + 1].id, kind: 'next' });
  for (let i = 0; i < nodes.length; i++)
    for (let j = i + 2; j < nodes.length; j++)
      if (nodes[i].room === nodes[j].room) edges.push({ from: nodes[i].id, to: nodes[j].id, kind: 'same-room' });
  return { nodes, edges };
}
