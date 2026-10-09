// tool_3 = cost calculation and constrained layout optimization (deterministic).
import {
  SPACE, APP_IDS, appById, cellRect, center, cellKey, clone, intersects, DEFAULT_CONSTRAINTS,
} from '../public/js/catalog.js';

const r3 = (v) => Math.round(v * 1000) / 1000;

export function listCells(zones, gap = DEFAULT_CONSTRAINTS.gap) {
  return zones.flatMap((z) => z.cells.map((c) => ({
    key: cellKey(z.id, c.id), zoneId: z.id, cellId: c.id, rect: cellRect(z, c, gap),
  })));
}

/** Usage frequency per app in [0,1] from interaction_logs. */
export function usageFrequency(logs = []) {
  const totals = {};
  for (const l of logs) totals[l.app] = (totals[l.app] || 0) + (l.launches || 0) + (l.minutes || 0) / 30;
  const max = Math.max(1, ...Object.values(totals));
  return Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, v / max]));
}

/**
 * [tool_3 evaluate] → cost_matrix: effort of using each app in each zone cell (lower is better).
 */
export function computeCostMatrix({ zones, apps, relevance, logs = [], constraints = DEFAULT_CONSTRAINTS }) {
  const cells = listCells(zones, constraints.gap);
  const freq = usageFrequency(logs);
  const habit = Object.fromEntries(logs.map((l) => [l.app, l.lastCell]));
  const rows = apps.map((app, i) => {
    const importance = 0.4 + (relevance[i] ?? 0.5) + 0.4 * (freq[app] || 0);
    const appAspect = appById(app)?.aspect ?? 1.3;
    return cells.map(({ rect }) => {
      const c = center(rect);
      const dist = Math.hypot(c.x - SPACE.eye.x, (c.y - SPACE.eye.y) * 1.3) / constraints.reachRadius;
      const reach = dist * importance; // important apps far from gaze are costly
      const aspect = 0.35 * Math.abs(Math.log(rect.w / rect.h / appAspect));
      const tooSmall = rect.w < constraints.minCellW || rect.h < constraints.minCellH ? 1 : 0;
      const habitTerm = habit[app] === 'periphery' ? 0.25 * (1 - Math.min(1, dist)) : habit[app] === 'center' ? 0.25 * Math.min(1, dist) : 0;
      return r3(reach + aspect + tooSmall + habitTerm);
    });
  });
  return { apps, cells: cells.map(({ key }) => key), rows };
}

/** [tool_3 compose] → assignment_prompt (language). */
export function composeAssignmentPrompt({ zones, apps, relevance, costMatrix }) {
  const lines = [];
  lines.push('You are placing application windows into the cells of spatial zones in an XR workspace.');
  lines.push('');
  lines.push('ZONES AND CELLS (positions in cm on a wall in front of the user; the user looks at x=160, y=80):');
  for (const z of zones) {
    lines.push(`- zone ${z.id} (${z.templateId}) at x=${Math.round(z.x)} y=${Math.round(z.y)} size ${Math.round(z.w)}×${Math.round(z.h)}:`);
    for (const c of z.cells) {
      const r = cellRect(z, c);
      lines.push(`    cell ${cellKey(z.id, c.id)}: ${Math.round(r.w)}×${Math.round(r.h)} cm, centre (${Math.round(r.x + r.w / 2)}, ${Math.round(r.y + r.h / 2)})`);
    }
  }
  lines.push('');
  lines.push('RECOMMENDED APPS WITH RELEVANCE TO THE USER GOAL (0–1):');
  apps.forEach((a, i) => lines.push(`- ${a} (${appById(a)?.name}): ${relevance[i].toFixed(2)}`));
  lines.push('');
  lines.push('INTERACTION COST MATRIX (rows = apps, columns = cells, lower = less effort):');
  lines.push(['app', ...costMatrix.cells].join(' | '));
  costMatrix.rows.forEach((row, i) => lines.push([costMatrix.apps[i], ...row.map((v) => v.toFixed(2))].join(' | ')));
  lines.push('');
  lines.push('TASK: Assign apps to cells. Each cell holds at most one app and each app goes in at most one cell.');
  lines.push('Prefer filling every cell. Put the most relevant apps in the lowest-cost cells, keep related apps');
  lines.push('in the same zone, and leave out the least relevant apps if there are more apps than cells.');
  lines.push('Return {"assignments":[{"cell":"<cell key>","app":"<app id>"}], "rationale":"<one sentence>"}.');
  return lines.join('\n');
}

/**
 * Validate and repair model output for app_assignments: only known cells/apps, one app per cell,
 * one cell per app; then fill empty cells greedily by lowest cost with unused apps.
 */
export function repairAssignments(raw, { cells, apps, costMatrix }) {
  const out = {};
  const used = new Set();
  const issues = [];
  for (const a of raw?.assignments || []) {
    if (!cells.includes(a.cell)) { issues.push(`unknown cell ${a.cell}`); continue; }
    if (!apps.includes(a.app)) { issues.push(`app ${a.app} not recommended`); continue; }
    if (out[a.cell] || used.has(a.app)) { issues.push(`duplicate ${a.cell}/${a.app}`); continue; }
    out[a.cell] = a.app;
    used.add(a.app);
  }
  for (const cell of cells) {
    if (out[cell]) continue;
    const j = costMatrix.cells.indexOf(cell);
    let best = null;
    apps.forEach((app, i) => {
      if (used.has(app)) return;
      const c = costMatrix.rows[i][j];
      if (!best || c < best.c) best = { app, c };
    });
    if (best) { out[cell] = best.app; used.add(best.app); issues.push(`filled ${cell} with ${best.app}`); }
  }
  return { assignments: out, issues };
}

/** Group cells of a zone into vertical columns by rx. */
function columnsOf(zone) {
  const cols = new Map();
  for (const c of zone.cells) {
    const k = c.rx.toFixed(4);
    if (!cols.has(k)) cols.set(k, []);
    cols.get(k).push(c);
  }
  return [...cols.entries()].sort((a, b) => a[0] - b[0]).map(([, cs]) => cs.sort((a, b) => a.ry - b.ry));
}

function redistribute(weights, total, minEach) {
  const sum = weights.reduce((a, b) => a + b, 0);
  let sizes = weights.map((w) => (w / sum) * total);
  // enforce minimum by blending toward an even split
  for (let t = 0; t <= 10 && sizes.some((s) => s < minEach - 1e-6); t++) {
    const even = total / weights.length;
    sizes = sizes.map((s) => s * 0.7 + even * 0.3);
  }
  return sizes;
}

/**
 * [tool_3 execute] → optimized_zones: cells resized by relevance of their assigned app, zones resized
 * and moved toward the gaze point, with no overlaps (among themselves or with obstacles) and within reach / size constraints.
 */
export function optimizeZones({ zones, assignments, apps, relevance, constraints = DEFAULT_CONSTRAINTS, obstacles = [] }) {
  const rel = (app) => (app ? relevance[apps.indexOf(app)] ?? 0.3 : 0);
  const out = clone(zones).map((z) => {
    const weightOf = (c) => 0.35 + rel(assignments[cellKey(z.id, c.id)]);
    const meanRel = z.cells.reduce((s, c) => s + rel(assignments[cellKey(z.id, c.id)]), 0) / z.cells.length;
    // size: more relevant content → larger zone, within constraints
    const scale = 0.85 + 0.35 * meanRel;
    const cols = columnsOf(z);
    const maxRows = Math.max(...cols.map((c) => c.length));
    const minW = cols.length * (constraints.minCellW + constraints.gap);
    const minH = maxRows * (constraints.minCellH + constraints.gap);
    const cx = z.x + z.w / 2;
    const cy = z.y + z.h / 2;
    z.w = Math.min(constraints.maxZoneW, Math.max(minW, z.w * scale));
    z.h = Math.min(constraints.maxZoneH, Math.max(minH, z.h * scale));
    z.x = cx - z.w / 2;
    z.y = cy - z.h / 2;
    // cell split ratios
    const colW = redistribute(cols.map((cs) => Math.max(...cs.map(weightOf))), 1, (constraints.minCellW + constraints.gap) / z.w);
    let rx = 0;
    cols.forEach((cs, i) => {
      const rowH = redistribute(cs.map(weightOf), 1, (constraints.minCellH + constraints.gap) / z.h);
      let ry = 0;
      cs.forEach((c, j) => {
        c.rx = r3(rx); c.rw = r3(colW[i]); c.ry = r3(ry); c.rh = r3(rowH[j]);
        ry += rowH[j];
      });
      rx += colW[i];
    });
    z.meanRel = meanRel;
    return z;
  });
  // position: the most relevant zone moves toward the gaze point
  const primary = [...out].sort((a, b) => b.meanRel - a.meanRel)[0];
  if (primary) {
    const c = center(primary);
    primary.x += (SPACE.eye.x - c.x) * 0.5;
    primary.y += (SPACE.eye.y - c.y) * 0.5;
  }
  // obstacles: existing Arrangement Zones and occlusion-free areas the proposal must not cover
  const obs = obstacles.map((o) => ({ x: o.x, y: o.y, w: o.w, h: o.h }));
  resolveOverlaps(out, primary, constraints, obs);
  // Not overlapping wins over reach: if both cannot hold, relax reach, then shrink toward minimum size.
  for (let t = 0; t < 6 && anyOverlap(out, obs); t++) {
    if (t > 0) for (const z of out) shrink(z, 0.9, constraints);
    resolveOverlaps(out, primary, { ...constraints, reachRadius: Infinity }, obs);
  }
  for (const z of out) { delete z.meanRel; z.optimized = true; }
  return out;
}

function anyOverlap(zones, obstacles) {
  const all = [...zones, ...obstacles];
  return zones.some((z) => all.some((o) => o !== z && intersects(z, o)));
}

function shrink(z, f, constraints) {
  const cols = new Set(z.cells.map((c) => c.rx.toFixed(3))).size;
  const minW = Math.max(...z.cells.map((c) => (constraints.minCellW + constraints.gap) / c.rw));
  const minH = Math.max(...z.cells.map((c) => (constraints.minCellH + constraints.gap) / c.rh));
  const c = center(z);
  z.w = Math.max(minW, cols * 10, z.w * f);
  z.h = Math.max(minH, z.h * f);
  z.x = c.x - z.w / 2;
  z.y = c.y - z.h / 2;
}

function withinReach(r, constraints) {
  const corners = [[r.x, r.y], [r.x + r.w, r.y], [r.x, r.y + r.h], [r.x + r.w, r.y + r.h]];
  return Math.max(...corners.map(([x, y]) => Math.hypot(x - SPACE.eye.x, y - SPACE.eye.y))) <= constraints.reachRadius + 1;
}

function clampToSpace(z, constraints) {
  z.x = Math.max(0, Math.min(SPACE.w - z.w, z.x));
  z.y = Math.max(0, Math.min(SPACE.h - z.h, z.y));
  // reach: pull the zone toward the eye until its farthest corner is within reach
  for (let t = 0; t < 30; t++) {
    const corners = [[z.x, z.y], [z.x + z.w, z.y], [z.x, z.y + z.h], [z.x + z.w, z.y + z.h]];
    const far = Math.max(...corners.map(([x, y]) => Math.hypot(x - SPACE.eye.x, y - SPACE.eye.y)));
    if (far <= constraints.reachRadius) break;
    const c = center(z);
    z.x += (SPACE.eye.x - c.x) * 0.1;
    z.y += (SPACE.eye.y - c.y) * 0.1;
  }
}

function resolveOverlaps(zones, anchor, constraints, obstacles = []) {
  const pad = 4;
  const fixed = new Set(obstacles);
  const items = [...zones, ...obstacles];
  for (let iter = 0; iter < 60; iter++) {
    let moved = false;
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const a = items[i], b = items[j];
        if (fixed.has(a) && fixed.has(b)) continue;
        const ap = { x: a.x - pad, y: a.y - pad, w: a.w + 2 * pad, h: a.h + 2 * pad };
        if (!intersects(ap, b)) continue;
        moved = true;
        // try moving the non-anchor zone first, then the other one; pick the smallest feasible move
        const pairs = b === anchor ? [[a, b], [b, a]] : [[b, a], [a, b]];
        let best = null;
        for (const [mover, other] of pairs) {
          if (fixed.has(mover)) continue;
          for (const m of [
            { dx: other.x + other.w + pad - mover.x, dy: 0 }, { dx: other.x - pad - (mover.x + mover.w), dy: 0 },
            { dx: 0, dy: other.y + other.h + pad - mover.y }, { dx: 0, dy: other.y - pad - (mover.y + mover.h) },
          ]) {
            const nx = mover.x + m.dx, ny = mover.y + m.dy;
            const fits = nx >= 0 && ny >= 0 && nx + mover.w <= SPACE.w && ny + mover.h <= SPACE.h && withinReach({ x: nx, y: ny, w: mover.w, h: mover.h }, constraints);
            const cost = Math.hypot(m.dx, m.dy) + (fits ? 0 : 1e4) + (mover === anchor ? 20 : 0);
            if (!best || cost < best.cost) best = { mover, ...m, cost };
          }
        }
        best.mover.x += best.dx;
        best.mover.y += best.dy;
      }
    }
    zones.forEach((z) => clampToSpace(z, constraints));
    if (!moved) break;
  }
}

export { APP_IDS };
