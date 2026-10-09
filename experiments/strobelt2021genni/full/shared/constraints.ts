// constraint_graph: a graph of allowed control-state sequences the generator must follow.
//
// Nodes carry a control state; a sequence s1..sn is allowed when there is a path
// START -> n1 -> ... -> nn -> END whose node states spell it. This is the Glushkov form of a
// regular expression over state ids, so the graph and the textual regex editor are two views on
// the same object: regex -> graph by Glushkov construction, graph -> regex by state elimination.
//
// An empty graph (no nodes, no START->END edge) means "unconstrained".

import type { StateId } from './states.ts';
import { STATE_IDS } from './states.ts';

export const START = 'START';
export const END = 'END';

export interface GNode {
  id: string;
  state: StateId;
}
export interface ConstraintGraph {
  nodes: GNode[];
  edges: [string, string][];
}

export const emptyGraph = (): ConstraintGraph => ({ nodes: [], edges: [] });
export const isUnconstrained = (g: ConstraintGraph) => g.nodes.length === 0 && g.edges.length === 0;

// ---------------------------------------------------------------- regex AST

export type Re =
  | { t: 'sym'; s: StateId }
  | { t: 'eps' }
  | { t: 'cat'; a: Re[] }
  | { t: 'alt'; a: Re[] }
  | { t: 'star'; r: Re }
  | { t: 'plus'; r: Re }
  | { t: 'opt'; r: Re };

export class RegexError extends Error {}

export function parseRegex(src: string): Re {
  const toks = src.match(/\d+|[()|?*+]|\S/g) ?? [];
  let i = 0;
  const peek = () => toks[i];
  function alt(): Re {
    const parts = [cat()];
    while (peek() === '|') {
      i++;
      parts.push(cat());
    }
    return parts.length === 1 ? parts[0] : { t: 'alt', a: parts };
  }
  function cat(): Re {
    const parts: Re[] = [];
    while (i < toks.length && peek() !== '|' && peek() !== ')') parts.push(post());
    if (parts.length === 0) return { t: 'eps' };
    return parts.length === 1 ? parts[0] : { t: 'cat', a: parts };
  }
  function post(): Re {
    let r = atom();
    while (peek() === '?' || peek() === '*' || peek() === '+') {
      const op = toks[i++];
      r = op === '?' ? { t: 'opt', r } : op === '*' ? { t: 'star', r } : { t: 'plus', r };
    }
    return r;
  }
  function atom(): Re {
    const tok = toks[i++];
    if (tok === undefined) throw new RegexError('unexpected end of expression');
    if (tok === '(') {
      const r = alt();
      if (toks[i++] !== ')') throw new RegexError('missing )');
      return r;
    }
    if (/^\d+$/.test(tok)) {
      const s = Number(tok);
      if (!STATE_IDS.includes(s)) throw new RegexError(`unknown control state ${s}`);
      return { t: 'sym', s };
    }
    throw new RegexError(`unexpected "${tok}"`);
  }
  const r = alt();
  if (i < toks.length) throw new RegexError(`unexpected "${toks[i]}"`);
  return r;
}

const PREC = { alt: 0, cat: 1, post: 2 } as const;
export function printRegex(r: Re, ctx = 0): string {
  const wrap = (s: string, p: number) => (p < ctx ? `(${s})` : s);
  switch (r.t) {
    case 'sym':
      return String(r.s);
    case 'eps':
      return '()';
    case 'cat':
      return wrap(r.a.map((x) => printRegex(x, PREC.cat)).join(' '), PREC.cat);
    case 'alt':
      return wrap(r.a.map((x) => printRegex(x, PREC.alt)).join(' | '), PREC.alt);
    case 'star':
      return printRegex(r.r, PREC.post + 1) + '*';
    case 'plus':
      return printRegex(r.r, PREC.post + 1) + '+';
    case 'opt':
      return printRegex(r.r, PREC.post + 1) + '?';
  }
}

// ---------------------------------------------------------------- regex -> graph (Glushkov)

export function regexToGraph(src: string): ConstraintGraph {
  if (src.trim() === '') return emptyGraph();
  const re = parseRegex(src);
  const nodes: GNode[] = [];
  const follow = new Map<string, Set<string>>();
  const addFollow = (from: Iterable<string>, to: Iterable<string>) => {
    for (const f of from) {
      const set = follow.get(f) ?? new Set<string>();
      for (const t of to) set.add(t);
      follow.set(f, set);
    }
  };
  type Info = { n: boolean; first: Set<string>; last: Set<string> };
  function walk(r: Re): Info {
    switch (r.t) {
      case 'sym': {
        const id = `n${nodes.length + 1}`;
        nodes.push({ id, state: r.s });
        return { n: false, first: new Set([id]), last: new Set([id]) };
      }
      case 'eps':
        return { n: true, first: new Set(), last: new Set() };
      case 'cat': {
        let acc = walk(r.a[0]);
        for (const part of r.a.slice(1)) {
          const nxt = walk(part);
          addFollow(acc.last, nxt.first);
          acc = {
            n: acc.n && nxt.n,
            first: acc.n ? new Set([...acc.first, ...nxt.first]) : acc.first,
            last: nxt.n ? new Set([...nxt.last, ...acc.last]) : nxt.last,
          };
        }
        return acc;
      }
      case 'alt': {
        const infos = r.a.map(walk);
        return {
          n: infos.some((x) => x.n),
          first: new Set(infos.flatMap((x) => [...x.first])),
          last: new Set(infos.flatMap((x) => [...x.last])),
        };
      }
      case 'star':
      case 'plus': {
        const x = walk(r.r);
        addFollow(x.last, x.first);
        return { n: r.t === 'star' || x.n, first: x.first, last: x.last };
      }
      case 'opt': {
        const x = walk(r.r);
        return { ...x, n: true };
      }
    }
  }
  const info = walk(re);
  const edges: [string, string][] = [];
  for (const f of info.first) edges.push([START, f]);
  for (const [from, tos] of follow) for (const t of tos) edges.push([from, t]);
  for (const l of info.last) edges.push([l, END]);
  if (info.n) edges.push([START, END]);
  return { nodes, edges };
}

// ---------------------------------------------------------------- graph -> regex (state elimination)

const key = (r: Re) => printRegex(r);
function mkCat(parts: Re[]): Re {
  const flat: Re[] = [];
  for (const p of parts) {
    if (p.t === 'eps') continue;
    if (p.t === 'cat') flat.push(...p.a);
    else flat.push(p);
  }
  // X X* -> X+
  const out: Re[] = [];
  for (const p of flat) {
    if (p.t === 'star') {
      // X X* -> X+  (X may be a sequence of several parts)
      const inner = partsOf(p.r);
      const tail = out.slice(out.length - inner.length);
      if (inner.length > 0 && tail.length === inner.length && tail.every((t, i) => key(t) === key(inner[i]))) {
        out.splice(out.length - inner.length, inner.length, { t: 'plus', r: p.r });
        continue;
      }
    }
    out.push(p);
  }
  if (out.length === 0) return { t: 'eps' };
  return out.length === 1 ? out[0] : { t: 'cat', a: out };
}
function mkAlt(a: Re, b: Re): Re {
  const items: Re[] = [];
  let hasEps = false;
  for (const x of [a, b]) {
    const xs = x.t === 'alt' ? x.a : x.t === 'opt' ? [x.r, { t: 'eps' } as Re] : [x];
    for (const y of xs) {
      if (y.t === 'eps') hasEps = true;
      else if (!items.some((z) => key(z) === key(y))) items.push(y);
    }
  }
  if (items.length === 0) return { t: 'eps' };
  const core: Re = items.length === 1 ? items[0] : factor(items);
  if (!hasEps) return core;
  if (core.t === 'star' || core.t === 'opt') return core;
  if (core.t === 'plus') return { t: 'star', r: core.r };
  return { t: 'opt', r: core };
}
const partsOf = (r: Re): Re[] => (r.t === 'cat' ? r.a : r.t === 'eps' ? [] : [r]);
/** a b c | a d c  ->  a (b | d) c */
function factor(items: Re[]): Re {
  const ps = items.map(partsOf);
  const minLen = Math.min(...ps.map((p) => p.length));
  let k = 0;
  while (k < minLen && ps.every((p) => key(p[k]) === key(ps[0][k]))) k++;
  let m = 0;
  while (m < minLen - k && ps.every((p) => key(p[p.length - 1 - m]) === key(ps[0][ps[0].length - 1 - m]))) m++;
  if (k + m === 0) {
    // group alternatives that share a first part: a b | a c | d -> a (b | c) | d
    const groups = new Map<string, Re[]>();
    for (const it of items) {
      const p = partsOf(it);
      const g = p.length ? key(p[0]) : '';
      groups.set(g, [...(groups.get(g) ?? []), it]);
    }
    if (groups.size === items.length) return { t: 'alt', a: items };
    const merged = [...groups.values()].map((g) => (g.length === 1 ? g[0] : factor(g)));
    return merged.length === 1 ? merged[0] : { t: 'alt', a: merged.flatMap((x) => (x.t === 'alt' ? x.a : [x])) };
  }
  const middles = ps.map((p) => mkCat(p.slice(k, p.length - m)));
  const mid = middles.reduce((a, b) => mkAlt(a, b));
  return mkCat([...ps[0].slice(0, k), mid, ...ps[0].slice(ps[0].length - m)]);
}

function mkStar(r: Re): Re {
  if (r.t === 'eps') return r;
  if (r.t === 'star' || r.t === 'plus' || r.t === 'opt') return { t: 'star', r: r.r };
  return { t: 'star', r };
}

/** Returns the regex text for a graph; '' for an unconstrained graph, null when nothing is allowed. */
export function graphToRegex(g: ConstraintGraph): string | null {
  if (isUnconstrained(g)) return '';
  const R = new Map<string, Map<string, Re>>();
  const get = (u: string, v: string) => R.get(u)?.get(v);
  const set = (u: string, v: string, r: Re) => {
    if (!R.has(u)) R.set(u, new Map());
    R.get(u)!.set(v, r);
  };
  const stateOf = new Map(g.nodes.map((n) => [n.id, n.state]));
  for (const [u, v] of g.edges) {
    if (v === START || u === END) continue;
    if (v !== END && !stateOf.has(v)) continue;
    const label: Re = v === END ? { t: 'eps' } : { t: 'sym', s: stateOf.get(v)! };
    const old = get(u, v);
    set(u, v, old ? mkAlt(old, label) : label);
  }
  for (const k of layerOrder(g)) {
    const loop = get(k, k);
    const loopRe = loop ? mkStar(loop) : ({ t: 'eps' } as Re);
    const ins = [...R.entries()].filter(([p, m]) => p !== k && m.has(k)).map(([p, m]) => [p, m.get(k)!] as const);
    const outs = [...(R.get(k) ?? new Map<string, Re>()).entries()].filter(([q]) => q !== k);
    for (const [p, rin] of ins) {
      for (const [q, rout] of outs) {
        const path = mkCat([rin, loopRe, rout]);
        const old = get(p, q);
        set(p, q, old ? mkAlt(old, path) : path);
      }
    }
    for (const m of R.values()) m.delete(k);
    R.delete(k);
  }
  const final = get(START, END);
  return final ? printRegex(final) : null;
}

// ---------------------------------------------------------------- queries

const succ = (g: ConstraintGraph, u: string) => g.edges.filter(([a]) => a === u).map(([, b]) => b);
const pred = (g: ConstraintGraph, v: string) => g.edges.filter(([, b]) => b === v).map(([a]) => a);

/** nodes ordered by BFS distance from START (used for elimination order and layout) */
export function layerOrder(g: ConstraintGraph): string[] {
  return [...layers(g).entries()].sort((a, b) => a[1] - b[1]).map(([id]) => id);
}

/** layer index for each node: shortest distance from START; unreachable nodes go last */
export function layers(g: ConstraintGraph): Map<string, number> {
  const depth = new Map<string, number>();
  const queue: string[] = [START];
  depth.set(START, 0);
  while (queue.length) {
    const u = queue.shift()!;
    for (const v of succ(g, u)) {
      if (v === END || depth.has(v)) continue;
      depth.set(v, depth.get(u)! + 1);
      queue.push(v);
    }
  }
  depth.delete(START);
  let max = Math.max(0, ...depth.values());
  for (const n of g.nodes) if (!depth.has(n.id)) depth.set(n.id, ++max);
  return depth;
}

/** Collapse consecutive repeats: the segment-level view of a per-word state sequence. */
export function collapse(seq: StateId[]): StateId[] {
  return seq.filter((s, i) => i === 0 || seq[i - 1] !== s);
}

function acceptsExact(g: ConstraintGraph, seq: StateId[]): boolean {
  const stateOf = new Map(g.nodes.map((n) => [n.id, n.state]));
  let cur = new Set([START]);
  for (const s of seq) {
    const nxt = new Set<string>();
    for (const u of cur) for (const v of succ(g, u)) if (v !== END && stateOf.get(v) === s) nxt.add(v);
    if (nxt.size === 0) return false;
    cur = nxt;
  }
  return [...cur].some((u) => succ(g, u).includes(END));
}

/** Can this (collapsed) sequence still be extended to an allowed one? */
export function allowsPrefix(g: ConstraintGraph, rawSeq: StateId[]): boolean {
  if (isUnconstrained(g)) return true;
  const seq = collapse(rawSeq);
  const stateOf = new Map(g.nodes.map((n) => [n.id, n.state]));
  let cur = new Set([START]);
  for (const s of seq) {
    const nxt = new Set<string>();
    for (const u of cur) for (const v of succ(g, u)) if (v !== END && stateOf.get(v) === s) nxt.add(v);
    if (nxt.size === 0) return false;
    cur = nxt;
  }
  return true;
}

/** Python/JS regex over a letter-encoded state string (state n -> letter A+n). */
export function toCharRegex(regex: string): string {
  return regex.replace(/\d+/g, (d) => String.fromCharCode(65 + Number(d))).replace(/\s+/g, '').replace(/\(\)/g, '');
}
export const encodeStates = (seq: StateId[]) => collapse(seq).map((s) => String.fromCharCode(65 + s)).join('');

/** Does the graph allow this state sequence (segment level; consecutive repeats are one segment)? */
export function accepts(g: ConstraintGraph, seq: StateId[]): boolean {
  if (isUnconstrained(g)) return true;
  return acceptsExact(g, collapse(seq)) || acceptsExact(g, seq);
}

/** Enumerate allowed state sequences (bounded), used to brief model_1 and in the UI. */
export function enumeratePaths(g: ConstraintGraph, maxLen = 16, maxPaths = 40): StateId[][] {
  const stateOf = new Map(g.nodes.map((n) => [n.id, n.state]));
  const out: StateId[][] = [];
  const seen = new Set<string>();
  const visits = new Map<string, number>();
  function dfs(u: string, path: StateId[]) {
    if (out.length >= maxPaths) return;
    for (const v of succ(g, u)) {
      if (out.length >= maxPaths) return;
      if (v === END) {
        const k = path.join(' ');
        if (!seen.has(k)) {
          seen.add(k);
          out.push([...path]);
        }
        continue;
      }
      if (path.length >= maxLen || (visits.get(v) ?? 0) >= 2) continue;
      visits.set(v, (visits.get(v) ?? 0) + 1);
      dfs(v, [...path, stateOf.get(v)!]);
      visits.set(v, visits.get(v)! - 1);
    }
  }
  dfs(START, []);
  return out.sort((a, b) => a.length - b.length);
}

// ---------------------------------------------------------------- tool compose & editing

const nextId = (g: ConstraintGraph) =>
  `n${Math.max(0, ...g.nodes.map((n) => Number(n.id.slice(1)) || 0)) + 1}`;

/**
 * tool compose: add one example's state sequence to the graph (exact language union).
 * Shares the longest prefix whose nodes are only reachable through that prefix, so no
 * sequences other than the example are added.
 */
export function mergeSequence(g: ConstraintGraph, rawSeq: StateId[]): ConstraintGraph {
  const seq = collapse(rawSeq);
  if (!isUnconstrained(g) && accepts(g, seq)) return g;
  const out: ConstraintGraph = { nodes: [...g.nodes], edges: [...g.edges] };
  const stateOf = new Map(out.nodes.map((n) => [n.id, n.state]));
  let cur = START;
  let i = 0;
  const onPath = new Set<string>();
  for (; i < seq.length; i++) {
    const cand = succ(out, cur).find(
      (v) => v !== END && stateOf.get(v) === seq[i] && pred(out, v).length === 1 && !onPath.has(v) && !succ(out, v).includes(v),
    );
    if (!cand) break;
    onPath.add(cand);
    cur = cand;
  }
  for (; i < seq.length; i++) {
    const id = nextId(out);
    out.nodes.push({ id, state: seq[i] });
    out.edges.push([cur, id]);
    cur = id;
  }
  if (!out.edges.some(([a, b]) => a === cur && b === END)) out.edges.push([cur, END]);
  return out;
}

export function addNode(g: ConstraintGraph, state: StateId): [ConstraintGraph, string] {
  const id = nextId(g);
  return [{ nodes: [...g.nodes, { id, state }], edges: g.edges }, id];
}
export function removeNode(g: ConstraintGraph, id: string): ConstraintGraph {
  return { nodes: g.nodes.filter((n) => n.id !== id), edges: g.edges.filter(([a, b]) => a !== id && b !== id) };
}
export function setNodeState(g: ConstraintGraph, id: string, state: StateId): ConstraintGraph {
  return { nodes: g.nodes.map((n) => (n.id === id ? { ...n, state } : n)), edges: g.edges };
}
export function toggleEdge(g: ConstraintGraph, from: string, to: string): ConstraintGraph {
  if (from === END || to === START) return g;
  const has = g.edges.some(([a, b]) => a === from && b === to);
  return {
    nodes: g.nodes,
    edges: has ? g.edges.filter(([a, b]) => !(a === from && b === to)) : [...g.edges, [from, to]],
  };
}
