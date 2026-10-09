// tool_2: programming-by-demonstration synthesizer.
// trace -> script. Re-run after every recorded action or trace edit (incremental from the user's view).
//
// Strategy: start from one primitive statement per trace row, then repeatedly fold the sequence:
//  * element loops: k-statement blocks repeated >= 2 times that differ only in one positional index
//    of one element path, increasing by 1 per block  -> foreach v in collection from i { ... }
//  * data loops: blocks that differ only in the input_data row they enter, increasing by 1
//    -> foreachRow { ... }
//  * pagination: X, click(N), X [, click(N), X]* [, click(N)]  -> paginate(next = N) { X }
// The fold covering the most statements wins; folding stops when nothing changes.
import type { Program, Selector, Stmt } from './dsl.ts';
import { walk } from './dsl.ts';
import type { Step, TraceRow } from './types.ts';
import { stepsToXPath } from './xpath.ts';

const HOLE = '$HOLE';

type Diff =
  | { kind: 'el'; key: string; a: number; b: number; coll: Step[] }
  | { kind: 'row'; a: number; b: number };

interface AU<T> { value: T; diffs: Diff[] }

let freshCounter = 0;
const fresh = () => `$v${++freshCounter}`;

function primitive(row: TraceRow): Stmt {
  const base = { id: '', traceIds: [row.id] };
  const sel: Selector = { root: null, steps: row.steps ?? [] };
  switch (row.type) {
    case 'goto': return { ...base, kind: 'goto', url: row.url };
    case 'scrape': return { ...base, kind: 'scrape', sel, column: sel.steps.at(-1)?.label ?? 'value' };
    case 'click': return { ...base, kind: 'click', sel };
    case 'enter': return { ...base, kind: 'enter', sel, source: row.source ?? { type: 'literal', text: row.value ?? '' } };
    case 'goBack': return { ...base, kind: 'goBack' };
  }
}

function auSel(a: Selector, b: Selector, vm: Map<string, string>): AU<Selector> | null {
  if ((a.root === null) !== (b.root === null)) return null;
  if (a.root !== null && vm.get(a.root) !== b.root) return null;
  if (a.steps.length !== b.steps.length) return null;
  let pos = -1;
  for (let i = 0; i < a.steps.length; i++) {
    const sa = a.steps[i]!;
    const sb = b.steps[i]!;
    if (sa.tag !== sb.tag) return null;
    if (sa.index !== sb.index) {
      if (pos >= 0 || sa.index === null || sb.index === null) return null;
      pos = i;
    }
  }
  if (pos < 0) return { value: a, diffs: [] };
  if (a.root !== null) return null; // only absolute paths can be generalised at this level
  const coll = a.steps.slice(0, pos + 1).map((s, i) => (i === pos ? { ...s, index: null } : s));
  return {
    value: { root: HOLE, steps: a.steps.slice(pos + 1) },
    diffs: [{ kind: 'el', key: stepsToXPath(coll), a: a.steps[pos]!.index!, b: b.steps[pos]!.index!, coll }],
  };
}

function auStmt(a: Stmt, b: Stmt, vm: Map<string, string>): AU<Stmt> | null {
  if (a.kind !== b.kind) return null;
  switch (a.kind) {
    case 'goto': return a.url === (b as typeof a).url ? { value: a, diffs: [] } : null;
    case 'goBack': return { value: a, diffs: [] };
    case 'scrape':
    case 'click': {
      const r = auSel(a.sel, (b as typeof a).sel, vm);
      return r && { value: { ...a, sel: r.value }, diffs: r.diffs };
    }
    case 'enter': {
      const bb = b as typeof a;
      const r = auSel(a.sel, bb.sel, vm);
      if (!r) return null;
      const sa = a.source;
      const sb = bb.source;
      if (sa.type === 'literal' || sb.type === 'literal') {
        if (sa.type !== sb.type || (sa as { text: string }).text !== (sb as { text: string }).text) return null;
        return { value: { ...a, sel: r.value }, diffs: r.diffs };
      }
      if (sb.type !== 'column' || sa.column !== sb.column) return null;
      if (sa.row === sb.row) return { value: { ...a, sel: r.value }, diffs: r.diffs };
      if (sa.row === null || sb.row === null) return null;
      return {
        value: { ...a, sel: r.value, source: { type: 'column', column: sa.column, row: null } },
        diffs: [...r.diffs, { kind: 'row', a: sa.row, b: sb.row }],
      };
    }
    case 'foreach': {
      const bb = b as typeof a;
      if (a.start !== bb.start) return null;
      const c = auSel(a.collection, bb.collection, vm);
      if (!c) return null;
      const body = auSeq(a.body, bb.body, new Map(vm).set(a.var, bb.var));
      return body && { value: { ...a, collection: c.value, body: body.value }, diffs: [...c.diffs, ...body.diffs] };
    }
    case 'foreachRow': {
      const bb = b as typeof a;
      if (a.start !== bb.start) return null;
      const body = auSeq(a.body, bb.body, vm);
      return body && { value: { ...a, body: body.value }, diffs: body.diffs };
    }
    case 'paginate': {
      const bb = b as typeof a;
      const n = auSel(a.next, bb.next, vm);
      if (!n) return null;
      const body = auSeq(a.body, bb.body, vm);
      return body && { value: { ...a, next: n.value, body: body.value }, diffs: [...n.diffs, ...body.diffs] };
    }
  }
}

function auSeq(as: Stmt[], bs: Stmt[], vm: Map<string, string>): AU<Stmt[]> | null {
  if (as.length !== bs.length) return null;
  const value: Stmt[] = [];
  const diffs: Diff[] = [];
  for (let i = 0; i < as.length; i++) {
    const r = auStmt(as[i]!, bs[i]!, vm);
    if (!r) return null;
    value.push(r.value);
    diffs.push(...r.diffs);
  }
  return { value, diffs };
}

/** The single dimension along which two blocks differ, or null if there is not exactly one. */
function dimension(diffs: Diff[]): Diff | null {
  if (!diffs.length) return null;
  const d0 = diffs[0]!;
  for (const d of diffs) {
    if (d.kind !== d0.kind || d.a !== d0.a || d.b !== d0.b) return null;
    if (d.kind === 'el' && d0.kind === 'el' && d.key !== d0.key) return null;
  }
  return d0.b === d0.a + 1 ? d0 : null;
}

function sameDim(d: Diff, d0: Diff, j: number): boolean {
  if (d.kind !== d0.kind || d.a !== d0.a + j) return false;
  return d.kind === 'row' || (d0.kind === 'el' && d.key === d0.key);
}

function fillHole(stmts: Stmt[], v: string): Stmt[] {
  const sel = (s: Selector): Selector => (s.root === HOLE ? { ...s, root: v } : s);
  return stmts.map((s): Stmt => {
    switch (s.kind) {
      case 'scrape': case 'click': case 'enter': return { ...s, sel: sel(s.sel) };
      case 'foreach': return { ...s, collection: sel(s.collection), body: fillHole(s.body, v) };
      case 'foreachRow': return { ...s, body: fillHole(s.body, v) };
      case 'paginate': return { ...s, next: sel(s.next), body: fillHole(s.body, v) };
      default: return s;
    }
  });
}

/** Merge trace provenance of structurally identical statement lists (so alerts can point at trace rows). */
function mergeProvenance(target: Stmt[], other: Stmt[]): Stmt[] {
  return target.map((s, i) => {
    const o = other[i];
    if (!o) return s;
    const merged = { ...s, traceIds: [...s.traceIds, ...o.traceIds] } as Stmt;
    if ('body' in merged && 'body' in o) (merged as { body: Stmt[] }).body = mergeProvenance(merged.body, o.body);
    return merged;
  });
}

interface Fold { start: number; end: number; replacement: Stmt }

function bestLoopFold(seq: Stmt[]): Fold | null {
  let best: Fold | null = null;
  const n = seq.length;
  for (let k = 1; k <= Math.floor(n / 2); k++) {
    for (let i = 0; i + 2 * k <= n; i++) {
      const first = auSeq(seq.slice(i, i + k), seq.slice(i + k, i + 2 * k), new Map());
      if (!first) continue;
      const d0 = dimension(first.diffs);
      if (!d0) continue;
      let reps = 2;
      while (i + (reps + 1) * k <= n) {
        const r = auSeq(seq.slice(i + (reps - 1) * k, i + reps * k), seq.slice(i + reps * k, i + (reps + 1) * k), new Map());
        const d = r && dimension(r.diffs);
        if (!d || !sameDim(d, d0, reps - 1)) break;
        reps++;
      }
      const covered = reps * k;
      if (best && covered <= best.end - best.start) continue;
      let body = first.value;
      for (let j = 1; j < reps; j++) body = mergeProvenance(body, seq.slice(i + j * k, i + (j + 1) * k));
      const traceIds = body.flatMap((s) => s.traceIds);
      const replacement: Stmt =
        d0.kind === 'el'
          ? (() => {
              const v = fresh();
              return { id: '', traceIds, kind: 'foreach', var: v, collection: { root: null, steps: d0.coll }, start: d0.a, body: fillHole(body, v) };
            })()
          : { id: '', traceIds, kind: 'foreachRow', start: d0.a, body };
      best = { start: i, end: i + covered, replacement };
    }
  }
  return best;
}

function identical(a: Stmt[], b: Stmt[]): boolean {
  const r = auSeq(a, b, new Map());
  return !!r && r.diffs.length === 0;
}

function bestPaginateFold(seq: Stmt[]): Fold | null {
  let best: Fold | null = null;
  const n = seq.length;
  for (let i = 0; i < n; i++) {
    for (let m = 1; i + 2 * m + 1 <= n; m++) {
      const click = seq[i + m]!;
      if (click.kind !== 'click' || click.sel.root !== null) continue;
      const X = seq.slice(i, i + m);
      if (!identical(X, seq.slice(i + m + 1, i + 2 * m + 1))) continue;
      let body = mergeProvenance(X, seq.slice(i + m + 1, i + 2 * m + 1));
      const clickIds = [...click.traceIds];
      let pos = i + 2 * m + 1;
      for (;;) {
        const c = seq[pos];
        if (!c || c.kind !== 'click' || !identical([c], [click])) break;
        const next = seq.slice(pos + 1, pos + 1 + m);
        if (next.length === m && identical(X, next)) {
          body = mergeProvenance(body, next);
          clickIds.push(...c.traceIds);
          pos += m + 1;
        } else {
          clickIds.push(...c.traceIds); // trailing click on "next"
          pos += 1;
          break;
        }
      }
      if (best && pos - i <= best.end - best.start) continue;
      best = {
        start: i,
        end: pos,
        replacement: { id: '', traceIds: [...body.flatMap((s) => s.traceIds), ...clickIds], kind: 'paginate', next: click.sel, body },
      };
    }
  }
  return best;
}

function identifier(label: string): string {
  const w = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return /^[a-z]/.test(w) ? w : `item${w ? '_' + w : ''}`;
}

/** Give statements ids, loop variables readable names and scrape statements unique column names. */
function finalize(body: Stmt[]): Stmt[] {
  let n = 0;
  const columns = new Map<string, number>();
  const rename = (stmts: Stmt[], names: Map<string, string>): Stmt[] =>
    stmts.map((s): Stmt => {
      const id = `s${++n}`;
      const sel = (x: Selector): Selector => (x.root ? { ...x, root: names.get(x.root) ?? x.root } : x);
      switch (s.kind) {
        case 'foreach': {
          const collection = sel(s.collection);
          let name = identifier(s.collection.steps.at(-1)?.label ?? 'item');
          const used = new Set(names.values());
          for (let k = 2; used.has(name); k++) name = `${identifier(s.collection.steps.at(-1)?.label ?? 'item')}${k}`;
          const inner = new Map(names).set(s.var, name);
          return { ...s, id, var: name, collection, body: rename(s.body, inner) };
        }
        case 'foreachRow': return { ...s, id, body: rename(s.body, names) };
        case 'paginate': return { ...s, id, next: sel(s.next), body: rename(s.body, names) };
        case 'scrape': {
          const base = s.sel.steps.at(-1)?.label ?? (s.sel.root ? names.get(s.sel.root) ?? 'value' : 'value');
          const count = (columns.get(base) ?? 0) + 1;
          columns.set(base, count);
          return { ...s, id, sel: sel(s.sel), column: count === 1 ? base : `${base} ${count}` };
        }
        case 'click': case 'enter': return { ...s, id, sel: sel(s.sel) };
        default: return { ...s, id };
      }
    });
  return rename(body, new Map());
}

function foldSeq(input: Stmt[]): Stmt[] {
  let seq = input;
  for (let guard = 0; guard < 200; guard++) {
    const fold = bestLoopFold(seq) ?? bestPaginateFold(seq);
    if (!fold) break;
    const r = fold.replacement;
    // a loop body may itself contain repetitions (e.g. result rows inside a data loop)
    const replacement = 'body' in r ? ({ ...r, body: foldSeq(r.body) } as Stmt) : r;
    seq = [...seq.slice(0, fold.start), replacement, ...seq.slice(fold.end)];
  }
  return seq;
}

export function synthesize(trace: TraceRow[]): Program {
  return { body: finalize(foldSeq(trace.map(primitive))) };
}

/** Map every trace row id to the statement generalising it (used to fill scraped_data_1 and link alerts). */
export function traceToStmt(p: Program): Map<string, Stmt> {
  const m = new Map<string, Stmt>();
  walk(p.body, (s) => {
    if (!('body' in s)) for (const t of s.traceIds) m.set(t, s);
  });
  walk(p.body, (s) => {
    if (s.kind === 'paginate') for (const t of s.traceIds) if (!m.has(t)) m.set(t, s);
  });
  return m;
}
