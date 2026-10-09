// Deterministic tool steps of the design: [tool execute] (layout), [tool translate] (gesture → constraint),
// plus the geometry used by [human modify] (sketch bending). Shared by the browser and the tests.

export const INNER_GAP = 1; // distance between lines of characters in the same session
export const BASE_OUTER_GAP = 2; // distance between sessions (scaled by the spacing constraint)
const STRAIGHTEN_WEIGHT = 60;

export function activeSessions(script, t) {
  return script.sessions.filter((s) => s.start <= t && t < s.end);
}

export function sessionOf(script, char, t) {
  return script.sessions.find((s) => s.start <= t && t < s.end && s.members.includes(char)) || null;
}

function flatPos(groups) {
  const p = {};
  let i = 0;
  for (const g of groups) for (const m of g.members) p[m] = i++;
  return p;
}

function enforceOrder(groups, t, orderCons) {
  for (let pass = 0; pass < 3; pass++) {
    for (const c of orderCons) {
      if (t < c.from || t >= c.to) continue;
      const ga = groups.findIndex((g) => g.members.includes(c.above));
      const gb = groups.findIndex((g) => g.members.includes(c.below));
      if (ga < 0 || gb < 0) continue;
      if (ga === gb) {
        const ms = groups[ga].members;
        const ia = ms.indexOf(c.above), ib = ms.indexOf(c.below);
        if (ia > ib) { ms.splice(ia, 1); ms.splice(ms.indexOf(c.below), 0, c.above); }
      } else if (ga > gb) {
        const [g] = groups.splice(ga, 1);
        groups.splice(gb, 0, g);
      }
    }
  }
}

function sortByRef(groups, ref) {
  const cur = flatPos(groups);
  for (const g of groups) {
    g.members.sort((a, b) => (ref[a] ?? cur[a] + 0.5) - (ref[b] ?? cur[b] + 0.5));
  }
  const bary = new Map();
  for (const g of groups) {
    const known = g.members.filter((m) => ref[m] !== undefined);
    const src = known.length ? known.map((m) => ref[m]) : g.members.map((m) => cur[m] + 0.5);
    bary.set(g, src.reduce((a, b) => a + b, 0) / src.length);
  }
  groups.sort((a, b) => bary.get(a) - bary.get(b));
}

/** Weighted isotonic regression (pool adjacent violators): nondecreasing fit. */
export function pav(values, weights) {
  const st = [];
  values.forEach((v, i) => {
    st.push({ v, w: weights[i], n: 1 });
    while (st.length > 1 && st[st.length - 2].v > st[st.length - 1].v) {
      const b = st.pop(), a = st.pop();
      const w = a.w + b.w;
      st.push({ v: (a.v * a.w + b.v * b.w) / w, w, n: a.n + b.n });
    }
  });
  return st.flatMap((b) => Array(b.n).fill(b.v));
}

/**
 * [tool execute] — compute a storyline layout from the story script and layout constraints.
 * Returns { timeframes, orders[t] = [{sid, members}], y[char][t] (null when absent), constraints, metrics, sketches }.
 */
export function computeLayout(script, constraints = []) {
  const T = script.timeframes;
  const orderCons = constraints.filter((c) => c.type === 'order');
  const straight = constraints.filter((c) => c.type === 'straighten');
  const spacingC = [...constraints].reverse().find((c) => c.type === 'spacing');
  const spacing = spacingC ? Math.min(3, Math.max(0.4, spacingC.value)) : 1;
  const outer = BASE_OUTER_GAP * spacing;

  const ord = [];
  for (let t = 0; t < T; t++) {
    const gs = activeSessions(script, t).map((s) => ({ sid: s.id, members: [...s.members] }));
    enforceOrder(gs, t, orderCons);
    ord.push(gs);
  }
  // Barycentric sweeps to reduce crossings, re-applying the order constraints after each sort.
  for (let it = 0; it < 4; it++) {
    for (let t = 1; t < T; t++) { sortByRef(ord[t], flatPos(ord[t - 1])); enforceOrder(ord[t], t, orderCons); }
    for (let t = T - 2; t >= 0; t--) { sortByRef(ord[t], flatPos(ord[t + 1])); enforceOrder(ord[t], t, orderCons); }
  }
  for (let t = 1; t < T; t++) { sortByRef(ord[t], flatPos(ord[t - 1])); enforceOrder(ord[t], t, orderCons); }

  // Vertical positions: keep each line close to its previous height (weighted, straightened lines weigh more),
  // subject to minimum gaps between sessions.
  const y = {};
  for (const c of script.characters) y[c.id] = Array(T).fill(null);
  const weightOf = (m, t) => (straight.some((c) => c.char === m && c.from <= t && t < c.to) ? STRAIGHTEN_WEIGHT : 1);
  for (let t = 0; t < T; t++) {
    const gs = ord[t];
    const S = [];
    let acc = 0;
    gs.forEach((g, i) => { S.push(acc); acc += (g.members.length - 1) * INNER_GAP + outer; });
    const desired = gs.map((g) => {
      let sw = 0, sv = 0;
      g.members.forEach((m, k) => {
        const prev = t > 0 ? y[m][t - 1] : null;
        if (prev === null) return;
        const w = weightOf(m, t);
        sw += w; sv += w * (prev - k * INNER_GAP);
      });
      return sw ? { top: sv / sw, w: sw } : null;
    });
    const z = desired.map((d, i) => (d ? d.top - S[i] : null));
    const w = desired.map((d) => (d ? d.w : 1e-3));
    for (let i = 0; i < z.length; i++) if (z[i] === null) z[i] = i > 0 ? z[i - 1] : null;
    for (let i = z.length - 1; i >= 0; i--) if (z[i] === null) z[i] = i < z.length - 1 ? z[i + 1] : 0;
    const fit = pav(z, w);
    gs.forEach((g, i) => g.members.forEach((m, k) => { y[m][t] = fit[i] + S[i] + k * INNER_GAP; }));
  }
  let minY = Infinity;
  for (const id in y) for (const v of y[id]) if (v !== null) minY = Math.min(minY, v);
  if (!isFinite(minY)) minY = 0;
  for (const id in y) y[id] = y[id].map((v) => (v === null ? null : +(v - minY).toFixed(4)));

  const layout = { timeframes: T, orders: ord, y, constraints: constraints.map((c) => ({ ...c })), sketches: [] };
  layout.metrics = computeMetrics(layout);
  return layout;
}

export function computeMetrics(layout) {
  const T = layout.timeframes;
  let crossings = 0, wiggles = 0, wiggleDistance = 0, height = 0;
  const spots = [];
  for (let t = 0; t < T; t++) {
    const pos = flatPos(layout.orders[t]);
    for (const id in layout.y) if (layout.y[id][t] !== null) height = Math.max(height, layout.y[id][t]);
    if (t === 0) continue;
    const prev = flatPos(layout.orders[t - 1]);
    const both = Object.keys(pos).filter((m) => prev[m] !== undefined);
    for (let i = 0; i < both.length; i++)
      for (let j = i + 1; j < both.length; j++) {
        const a = both[i], b = both[j];
        if (Math.sign(prev[a] - prev[b]) !== Math.sign(pos[a] - pos[b])) { crossings++; spots.push({ t, a, b }); }
      }
    for (const m of both) {
      const d = Math.abs(layout.y[m][t] - layout.y[m][t - 1]);
      if (d > 0.01) { wiggles++; wiggleDistance += d; }
    }
  }
  return { crossings, wiggles, wiggleDistance: +wiggleDistance.toFixed(2), height: +height.toFixed(2), crossingSpots: spots.slice(0, 40) };
}

function presenceRun(layout, char, t) {
  const ys = layout.y[char];
  if (!ys || ys[t] === null) return null;
  let a = t, b = t;
  while (a > 0 && ys[a - 1] !== null) a--;
  while (b < ys.length - 1 && ys[b + 1] !== null) b++;
  return { from: a, to: b + 1 };
}

/**
 * [tool translate] — turn a spatial edit gesture into a layout constraint record.
 * gesture: {kind:'drag', char, t, targetY} | {kind:'dblclick', char, t}
 */
export function translateGesture(layout, script, g) {
  if (g && g.kind === 'stretch') {
    const cur = [...layout.constraints].reverse().find((c) => c.type === 'spacing');
    const value = +Math.min(3, Math.max(0.4, (cur ? cur.value : 1) * g.factor)).toFixed(2);
    return { type: 'spacing', value };
  }
  if (!g || !layout.y[g.char] || layout.y[g.char][g.t] === null) return null;
  if (g.kind === 'dblclick') {
    const run = presenceRun(layout, g.char, g.t);
    return { type: 'straighten', char: g.char, from: run.from, to: run.to };
  }
  if (g.kind === 'drag') {
    const cy = layout.y[g.char][g.t];
    const others = Object.keys(layout.y).filter((m) => m !== g.char && layout.y[m][g.t] !== null);
    const sess = sessionOf(script, g.char, g.t);
    const range = sess ? { from: sess.start, to: sess.end } : presenceRun(layout, g.char, g.t);
    if (g.targetY < cy) {
      const passed = others.filter((m) => layout.y[m][g.t] > g.targetY && layout.y[m][g.t] < cy);
      if (!passed.length) return null;
      const top = passed.reduce((a, b) => (layout.y[a][g.t] < layout.y[b][g.t] ? a : b));
      return { type: 'order', above: g.char, below: top, ...range };
    }
    const passed = others.filter((m) => layout.y[m][g.t] < g.targetY && layout.y[m][g.t] > cy);
    if (!passed.length) return null;
    const bottom = passed.reduce((a, b) => (layout.y[a][g.t] > layout.y[b][g.t] ? a : b));
    return { type: 'order', above: bottom, below: g.char, ...range };
  }
  return null;
}

/** Add a constraint, dropping earlier ones it contradicts (reverse order over an overlapping range, same line straightened, spacing). */
export function addConstraint(constraints, c) {
  const overlaps = (a, b) => a.from < b.to && b.from < a.to;
  const kept = constraints.filter((o) => {
    if (c.type === 'spacing') return o.type !== 'spacing';
    if (c.type === 'order' && o.type === 'order') {
      const samePair = (o.above === c.below && o.below === c.above) || (o.above === c.above && o.below === c.below);
      return !(samePair && overlaps(o, c));
    }
    if (c.type === 'straighten' && o.type === 'straighten') return !(o.char === c.char && overlaps(o, c));
    return true;
  });
  return [...kept, c];
}

/** Validate a model-chosen layout_action against the script and layout; returns {ok, action|error}. */
export function validateAction(script, layout, a) {
  const T = script.timeframes;
  const ids = new Set(script.characters.map((c) => c.id));
  if (!a || typeof a !== 'object') return { ok: false, error: 'action must be an object' };
  const range = () => Number.isInteger(a.from) && Number.isInteger(a.to) && a.from >= 0 && a.to <= T && a.from < a.to;
  switch (a.type) {
    case 'stop':
      return { ok: true, action: { type: 'stop' } };
    case 'spacing':
      if (typeof a.value !== 'number' || a.value < 0.4 || a.value > 3) return { ok: false, error: 'spacing value must be a number in [0.4, 3]' };
      return { ok: true, action: { type: 'spacing', value: a.value } };
    case 'straighten':
      if (!ids.has(a.char)) return { ok: false, error: `unknown character "${a.char}"` };
      if (!range()) return { ok: false, error: `from/to must satisfy 0 <= from < to <= ${T}` };
      if (!layout.y[a.char].slice(a.from, a.to).some((v) => v !== null)) return { ok: false, error: `${a.char} is not present in [${a.from}, ${a.to})` };
      return { ok: true, action: { type: 'straighten', char: a.char, from: a.from, to: a.to } };
    case 'order': {
      if (!ids.has(a.above) || !ids.has(a.below) || a.above === a.below) return { ok: false, error: 'above/below must be two different known characters' };
      if (!range()) return { ok: false, error: `from/to must satisfy 0 <= from < to <= ${T}` };
      let both = false;
      for (let t = a.from; t < a.to; t++) if (layout.y[a.above][t] !== null && layout.y[a.below][t] !== null) both = true;
      if (!both) return { ok: false, error: `${a.above} and ${a.below} are never present together in [${a.from}, ${a.to})` };
      return { ok: true, action: { type: 'order', above: a.above, below: a.below, from: a.from, to: a.to } };
    }
    default:
      return { ok: false, error: `unknown action type "${a.type}"` };
  }
}

/** [tool execute] for an agent step: apply a validated action to the constraint set and recompute. */
export function executeAction(script, layout, action) {
  if (action.type === 'stop') return layout;
  const next = computeLayout(script, addConstraint(layout.constraints, action));
  next.sketches = layout.sketches.map((s) => ({ ...s }));
  return next;
}

// ---------- geometry (data units: x = time, y = layout units) ----------

const smooth = (s) => s * s * (3 - 2 * s);
export const HOLD = 0.6; // fraction of a timeframe a line stays flat

function interpPath(path, x) {
  if (x <= path[0][0]) return path[0][1];
  for (let i = 1; i < path.length; i++) {
    if (x <= path[i][0]) {
      const [x0, y0] = path[i - 1], [x1, y1] = path[i];
      return x1 === x0 ? y1 : y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return path[path.length - 1][1];
}

/** Vertical displacement a sketch applies at x: the sketch's deviation from its own chord. */
export function sketchDisplacement(sketch, x) {
  const p = sketch.path;
  const xa = p[0][0], xb = p[p.length - 1][0];
  if (x < xa || x > xb || xb - xa < 1e-6) return 0;
  const chord = p[0][1] + ((p[p.length - 1][1] - p[0][1]) * (x - xa)) / (xb - xa);
  return interpPath(p, x) - chord;
}

/** Line segments for one character, as arrays of [x, y]; sketches already applied. */
export function linePoints(layout, char) {
  const ys = layout.y[char];
  const segs = [];
  let cur = null;
  for (let t = 0; t < layout.timeframes; t++) {
    if (ys[t] === null) { cur = null; continue; }
    if (!cur) { cur = []; segs.push(cur); }
    for (let s = 0; s <= 6; s++) cur.push([t + (HOLD * s) / 6, ys[t]]);
    if (t + 1 < layout.timeframes && ys[t + 1] !== null) {
      for (let s = 1; s < 10; s++) cur.push([t + HOLD + ((1 - HOLD) * s) / 10, ys[t] + (ys[t + 1] - ys[t]) * smooth(s / 10)]);
    }
  }
  for (const sk of layout.sketches || []) {
    if (!sk.chars.includes(char)) continue;
    for (const seg of segs) for (const p of seg) p[1] += sketchDisplacement(sk, p[0]);
  }
  return segs;
}

/** [human modify] geometry — bend the lines inside a selected region along a sketched path. Returns a new layout version. */
export function applySketch(layout, region, path) {
  const pts = [...path].filter((p) => p[0] >= region.x0 && p[0] <= region.x1).sort((a, b) => a[0] - b[0]);
  if (pts.length < 2) return null;
  const chars = Object.keys(layout.y).filter((c) =>
    linePoints(layout, c).some((seg) => seg.some(([x, yy]) => x >= region.x0 && x <= region.x1 && yy >= region.y0 && yy <= region.y1)));
  if (!chars.length) return null;
  return { ...layout, sketches: [...(layout.sketches || []), { region: { ...region }, path: pts, chars }] };
}
