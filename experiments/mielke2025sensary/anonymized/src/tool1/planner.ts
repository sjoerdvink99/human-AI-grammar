// P1 tool_1 translate: r1 (pose) + r4 (target) + r5 (mode) → r6 (planned path).
//   direct  — straight line to the target (the robot stops if it hits something)
//   planned — shortest obstacle-free path (A* on an occupancy grid inflated by the robot radius)
//   survey  — lawnmower sweep over the rectangle spanned by the robot and the target, each leg planned with A*
import type { R1Pose, R4Target, R5Mode, R6Path } from '../state';
import { isBlocked, type World } from '../tool3/world';
import { ROBOT_RADIUS } from '../tool3/robot';

const CELL = 0.5;
export const SURVEY_SPACING = 3;

export function planPath(world: World, r1: R1Pose, r4: R4Target, r5: R5Mode): R6Path {
  if (r5 === 'direct') return [{ x: r4.x, y: r4.y }];
  if (r5 === 'planned') return astar(world, r1, r4) ?? [];
  return surveyPath(world, r1, r4);
}

function surveyPath(world: World, r1: R1Pose, r4: R4Target): R6Path {
  const x0 = Math.min(r1.x, r4.x);
  const x1 = Math.max(r1.x, r4.x);
  const y0 = Math.min(r1.y, r4.y);
  const y1 = Math.max(r1.y, r4.y);
  const corners: R4Target[] = [];
  const startLeft = Math.abs(r1.x - x0) <= Math.abs(r1.x - x1);
  const ascending = r1.y <= r4.y;
  const n = Math.max(1, Math.round((y1 - y0) / SURVEY_SPACING));
  for (let i = 0; i <= n; i++) {
    const y = ascending ? y0 + ((y1 - y0) * i) / n : y1 - ((y1 - y0) * i) / n;
    const leftFirst = i % 2 === 0 ? startLeft : !startLeft;
    corners.push({ x: leftFirst ? x0 : x1, y }, { x: leftFirst ? x1 : x0, y });
  }
  // connect sweep corners with obstacle-aware legs; skip unreachable corners
  const path: R6Path = [];
  let from: R4Target = { x: r1.x, y: r1.y };
  for (const c of corners) {
    const free = nearestFree(world, c);
    if (!free) continue;
    const leg = astar(world, from, free);
    if (!leg) continue;
    path.push(...leg);
    from = free;
  }
  return path;
}

function nearestFree(world: World, p: R4Target): R4Target | null {
  if (!isBlocked(world, p.x, p.y, ROBOT_RADIUS)) return p;
  for (let r = CELL; r < 4; r += CELL) {
    for (let a = 0; a < 16; a++) {
      const q = { x: p.x + Math.cos((a / 16) * 2 * Math.PI) * r, y: p.y + Math.sin((a / 16) * 2 * Math.PI) * r };
      if (!isBlocked(world, q.x, q.y, ROBOT_RADIUS)) return q;
    }
  }
  return null;
}

/** A* on an 8-connected grid. Returns simplified waypoints (excluding the start), or null if unreachable. */
export function astar(world: World, from: R4Target, to: R4Target): R6Path | null {
  const cols = Math.ceil(world.width / CELL);
  const rows = Math.ceil(world.height / CELL);
  const idx = (c: number, r: number) => r * cols + c;
  const toCell = (p: R4Target) => [
    Math.min(cols - 1, Math.max(0, Math.floor(p.x / CELL))),
    Math.min(rows - 1, Math.max(0, Math.floor(p.y / CELL))),
  ];
  const centre = (c: number, r: number) => ({ x: (c + 0.5) * CELL, y: (r + 0.5) * CELL });
  const blocked = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const p = centre(c, r);
      blocked[idx(c, r)] = isBlocked(world, p.x, p.y, ROBOT_RADIUS) ? 1 : 0;
    }
  const [sc, sr] = toCell(from);
  const [gc, gr] = toCell(to);
  if (blocked[idx(gc, gr)]) return null;
  blocked[idx(sc, sr)] = 0; // the robot is where it is

  const g = new Float32Array(cols * rows).fill(Infinity);
  const parent = new Int32Array(cols * rows).fill(-1);
  const closed = new Uint8Array(cols * rows);
  const h = (c: number, r: number) => Math.hypot(c - gc, r - gr);
  // binary heap of [f, index]
  const heap: [number, number][] = [];
  const push = (item: [number, number]) => {
    heap.push(item);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= heap[i][0]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = (): [number, number] => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  g[idx(sc, sr)] = 0;
  push([h(sc, sr), idx(sc, sr)]);
  const goal = idx(gc, gr);
  while (heap.length) {
    const [, cur] = pop();
    if (closed[cur]) continue;
    closed[cur] = 1;
    if (cur === goal) break;
    const cc = cur % cols;
    const cr = Math.floor(cur / cols);
    for (let dr = -1; dr <= 1; dr++)
      for (let dc = -1; dc <= 1; dc++) {
        if (!dc && !dr) continue;
        const nc = cc + dc;
        const nr = cr + dr;
        if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
        const ni = idx(nc, nr);
        if (blocked[ni] || closed[ni]) continue;
        if (dc && dr && (blocked[idx(cc + dc, cr)] || blocked[idx(cc, cr + dr)])) continue; // no corner cutting
        const ng = g[cur] + Math.hypot(dc, dr);
        if (ng < g[ni]) {
          g[ni] = ng;
          parent[ni] = cur;
          push([ng + h(nc, nr), ni]);
        }
      }
  }
  if (!closed[goal]) return null;
  const cells: R4Target[] = [];
  for (let c = goal; c !== -1 && c !== idx(sc, sr); c = parent[c]) cells.push(centre(c % cols, Math.floor(c / cols)));
  cells.reverse();
  if (cells.length) cells[cells.length - 1] = { x: to.x, y: to.y };
  return simplify(world, from, cells);
}

/** Drop waypoints that can be skipped with a collision-free straight segment (string pulling). */
function simplify(world: World, from: R4Target, pts: R4Target[]): R6Path {
  const out: R4Target[] = [];
  let anchor = from;
  let i = 0;
  while (i < pts.length) {
    let j = pts.length - 1;
    while (j > i && !segmentFree(world, anchor, pts[j])) j--;
    out.push(pts[j]);
    anchor = pts[j];
    i = j + 1;
  }
  return out;
}

export function segmentFree(world: World, a: R4Target, b: R4Target): boolean {
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  const steps = Math.ceil(d / 0.2);
  for (let s = 1; s <= steps; s++) {
    const t = s / steps;
    if (isBlocked(world, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, ROBOT_RADIUS * 0.9)) return false;
  }
  return true;
}
