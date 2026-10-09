// tool_1: the plan engine. It owns the floor plan (r1) and performs every tool_1 step in the design:
//   P1 translate  r1 -> r2           renderPlanSvg
//   P2 assign     r6 -> r7           assignRooms
//   P2 compose    r6+r7+r9 -> r10_1  composeTables
//   P3 select     r10+r8+r9 -> r11   selectSpans
//   P3 modify     r10_1+r9_2 -> r10_2 modifyTables
//   P5 translate  r13 -> r14         translateGraph
import {
  CATEGORIES, OUTSIDE,
  type Category, type ContentLabel, type FloorPlan, type Instruction, type PlanImage, type Program,
  type RoomTable, type SpanSelection, type TableRow, type TourGraph, type Transcript, type Zone, type ZoneRoomLabel,
} from '../types';
import { centroid, roomAt } from '../geometry';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

// ---------- P1 translate: r1 -> r2 ----------
export function renderPlanSvg(plan: FloorPlan): PlanImage {
  const fills = ['#f4efe6', '#e9f0f5', '#eef3e8', '#f5ebef', '#f1eef7', '#f7f3e3'];
  const rooms = plan.rooms
    .map((r, i) => {
      const pts = r.polygon.map((p) => p.join(',')).join(' ');
      const [cx, cy] = centroid(r.polygon);
      return `<polygon points="${pts}" fill="${fills[i % fills.length]}" stroke="#3b3b3b" stroke-width="4"/>` +
        `<text x="${cx}" y="${cy}" text-anchor="middle" dominant-baseline="middle" font-family="system-ui,sans-serif" font-size="20" fill="#8a8578">${esc(r.name)}</text>`;
    })
    .join('');
  const doors = plan.doors
    .map((d) => `<circle cx="${d.x}" cy="${d.y}" r="14" fill="#ffffff" stroke="#3b3b3b" stroke-width="2" stroke-dasharray="4 3"/>`)
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${plan.width} ${plan.height}" width="${plan.width}" height="${plan.height}">` +
    `<rect width="100%" height="100%" fill="#ffffff"/>${rooms}${doors}</svg>`;
}

// ---------- P2 assign: r6 -> r7 ----------
export function assignRooms(plan: FloorPlan, zones: Zone[]): ZoneRoomLabel[] {
  return zones.map((z) => ({ zoneId: z.id, room: roomAt(plan, z.center)?.name ?? OUTSIDE }));
}

/** Allowed values of r7. */
export const roomCategories = (plan: FloorPlan) => [...plan.rooms.map((r) => r.name), OUTSIDE];

// ---------- P2 compose: r6 + r7 + r8 + r9 -> r10 (one table per room) ----------
export const TABLE_COLUMNS: (keyof TableRow)[] = ['zoneId', 'x', 'y', 'radius', 'room', 'clipId', 'transcript', 'category', 'confidence'];

export function composeTables(zones: Zone[], rooms: ZoneRoomLabel[], transcripts: Transcript[], labels: ContentLabel[]): RoomTable[] {
  const byRoom = new Map<string, TableRow[]>();
  for (const z of zones) {
    const room = rooms.find((r) => r.zoneId === z.id)?.room ?? OUTSIDE;
    const tr = transcripts.find((t) => t.zoneId === z.id);
    const lab = labels.find((l) => l.zoneId === z.id);
    if (!lab) throw new Error(`No content label (r9) for ${z.id}`);
    const row: TableRow = {
      zoneId: z.id, x: Math.round(z.center[0]), y: Math.round(z.center[1]), radius: z.radius, room,
      clipId: tr?.clipId ?? '', transcript: tr?.text ?? '', category: lab.category, confidence: lab.confidence,
    };
    if (!byRoom.has(room)) byRoom.set(room, []);
    byRoom.get(room)!.push(row);
  }
  return [...byRoom.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([room, rows]) => ({ room, columns: TABLE_COLUMNS, rows }));
}

// ---------- P3 select: r10 + r8 + r9 -> r11 ----------
/** Cue words per category. A span is flagged when it cues a category other than the assigned one. */
export const CUE_WORDS: Record<Category, string[]> = {
  welcome: ['welcome', 'hello', 'hi', 'begin', 'start', 'introduction', 'glad', 'thank you for'],
  exhibit: ['painting', 'painted', 'artist', 'sculpture', 'century', 'created', 'exhibit', 'collection', 'canvas', 'portrait', 'bronze', 'marble', 'artwork'],
  directions: ['turn left', 'turn right', 'left', 'right', 'ahead', 'straight', 'next room', 'continue', 'walk', 'stairs', 'follow', 'corridor'],
  safety: ['emergency', 'caution', 'careful', 'do not touch', 'do not', 'fire', 'evacuate', 'slippery', 'please keep'],
  ambient: ['music', 'sound of', 'listen', 'birdsong', 'ambience'],
};

export function selectSpans(tables: RoomTable[], transcripts: Transcript[], labels: ContentLabel[]): SpanSelection[] {
  const out: SpanSelection[] = [];
  const zoneIds = tables.flatMap((t) => t.rows.map((r) => r.zoneId));
  for (const zoneId of zoneIds) {
    const tr = transcripts.find((t) => t.zoneId === zoneId);
    const lab = labels.find((l) => l.zoneId === zoneId);
    if (!tr || !lab) continue;
    const text = tr.text;
    const lower = text.toLowerCase();
    if (!text.trim()) {
      out.push({ zoneId, start: 0, end: 0, text: '', reason: 'No transcript: category was assigned without speech content' });
      continue;
    }
    const taken: [number, number][] = [];
    for (const cat of CATEGORIES) {
      if (cat === lab.category) continue;
      // longer cues first so "do not touch" wins over "do not"
      for (const cue of [...CUE_WORDS[cat]].sort((a, b) => b.length - a.length)) {
        const re = new RegExp(`\\b${cue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'g');
        let m: RegExpExecArray | null;
        while ((m = re.exec(lower))) {
          const s = m.index, e = m.index + cue.length;
          if (taken.some(([a, b]) => s < b && e > a)) continue;
          taken.push([s, e]);
          out.push({ zoneId, start: s, end: e, text: text.slice(s, e), reason: `suggests "${cat}" but labelled "${lab.category}"` });
        }
      }
    }
    if (lab.confidence < 0.6) {
      out.push({ zoneId, start: 0, end: text.length, text, reason: `low model confidence (${lab.confidence.toFixed(2)})` });
    }
  }
  return out;
}

// ---------- P3 modify: r10_1 + r9_2 -> r10_2 ----------
export function modifyTables(tables: RoomTable[], labels: ContentLabel[]): RoomTable[] {
  return tables.map((t) => ({
    ...t,
    rows: t.rows.map((row) => {
      const lab = labels.find((l) => l.zoneId === row.zoneId);
      return lab ? { ...row, category: lab.category, confidence: lab.confidence } : row;
    }),
  }));
}

// ---------- P5 translate: r13 -> r14 ----------
/** Room-level shortest path through doors (BFS), returning the door points to walk through. */
function doorRoute(plan: FloorPlan, fromRoomId: string | undefined, toRoomId: string | undefined): [number, number][] {
  if (!fromRoomId || !toRoomId || fromRoomId === toRoomId) return [];
  const prev = new Map<string, { room: string; door: [number, number] }>();
  const queue = [fromRoomId];
  const seen = new Set(queue);
  while (queue.length) {
    const cur = queue.shift()!;
    if (cur === toRoomId) break;
    for (const d of plan.doors) {
      const other = d.rooms[0] === cur ? d.rooms[1] : d.rooms[1] === cur ? d.rooms[0] : undefined;
      if (other && !seen.has(other)) {
        seen.add(other);
        prev.set(other, { room: cur, door: [d.x, d.y] });
        queue.push(other);
      }
    }
  }
  if (!prev.has(toRoomId)) return [];
  const path: [number, number][] = [];
  for (let r = toRoomId; r !== fromRoomId; r = prev.get(r)!.room) path.unshift(prev.get(r)!.door);
  return path;
}

/** Walk the graph's `next` edges from the first node and emit a MOVE/PLAY script. */
export function translateGraph(graph: TourGraph, plan?: FloorPlan): Program {
  if (graph.nodes.length === 0) throw new Error('Tour graph (r13) has no nodes');
  const next = new Map(graph.edges.filter((e) => e.kind === 'next').map((e) => [e.from, e.to]));
  const hasIncoming = new Set(graph.edges.filter((e) => e.kind === 'next').map((e) => e.to));
  let cur: string | undefined = graph.nodes.find((n) => !hasIncoming.has(n.id))?.id ?? graph.nodes[0].id;
  const order: string[] = [];
  while (cur && !order.includes(cur)) {
    order.push(cur);
    cur = next.get(cur);
  }
  const instructions: Instruction[] = [];
  const lines: string[] = [`# tour program: ${order.length} stops`];
  let pos: [number, number] | undefined;
  for (const id of order) {
    const n = graph.nodes.find((x) => x.id === id)!;
    const radius = n.radius;
    const target: [number, number] = [n.x, n.y];
    if (!pos) {
      // start a little outside the first zone so the listener walks in
      pos = [n.x, Math.min((plan?.height ?? n.y + radius * 2) - 10, n.y + radius * 1.6)];
      instructions.push({ op: 'MOVE', x: Math.round(pos[0]), y: Math.round(pos[1]) });
      lines.push(`START ${Math.round(pos[0])} ${Math.round(pos[1])}`);
    }
    if (plan) {
      const from = roomAt(plan, pos)?.id;
      const to = roomAt(plan, target)?.id;
      for (const d of doorRoute(plan, from, to)) {
        instructions.push({ op: 'MOVE', x: d[0], y: d[1] });
        lines.push(`MOVE ${d[0]} ${d[1]}   # through door`);
        pos = d;
      }
    }
    // stop just inside the zone, on the side we come from
    const dx = pos[0] - target[0], dy = pos[1] - target[1];
    const dist = Math.hypot(dx, dy) || 1;
    const k = Math.min(1, (radius * 0.5) / dist);
    const stop: [number, number] = [Math.round(target[0] + dx * k), Math.round(target[1] + dy * k)];
    instructions.push({ op: 'MOVE', x: stop[0], y: stop[1] });
    instructions.push({ op: 'PLAY', clipId: n.clipId, zoneId: n.zoneId, sx: n.x, sy: n.y, radius });
    lines.push(`MOVE ${stop[0]} ${stop[1]}`);
    lines.push(`PLAY ${n.zoneId} SOURCE ${n.x} ${n.y} RADIUS ${radius}   # ${n.room} · ${n.category}`);
    pos = stop;
  }
  return { source: lines.join('\n'), instructions };
}
