// tool_2 generate: trace -> script (program synthesis by generalization rules)
//
// Rules, applied in order:
//  1. Element loops: consecutive scrapes whose paths differ only in the
//     nth-child index of one segment, repeating the same per-item pattern for
//     >= 2 items, become `for each element in <collection>` with relative selectors.
//  2. Pagination: page blocks separated by clicks on the same navigating
//     selector, with structurally equal bodies, become `repeat for each page`.
//  3. Row loop: if any `enter` is bound to an input_data column, the whole
//     program is wrapped in `for each row in input_data`.
import type { Script, Stmt, TraceRow } from '../types';
import { parsePath, segmentBase, type Segment } from './selectors';

let n = 0;
const sid = () => `s${(n++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export const DEFAULT_MAX_PAGES = 5;

type Scrape = Extract<Stmt, { kind: 'scrape' }>;

function toStmt(t: TraceRow): Stmt {
  switch (t.kind) {
    case 'goto':
      return { id: sid(), kind: 'goto', url: t.value || t.pageUrl };
    case 'enter':
      return t.column
        ? { id: sid(), kind: 'enter', selector: t.selector, column: t.column }
        : { id: sid(), kind: 'enter', selector: t.selector, literal: t.value };
    case 'click':
      return { id: sid(), kind: 'click', selector: t.selector, navigates: t.navigates };
    case 'submit':
      return { id: sid(), kind: 'submit', selector: t.selector };
    case 'scrape_text':
    case 'scrape_link':
      return {
        id: sid(), kind: 'scrape', selector: t.selector, attr: t.kind === 'scrape_link' ? 'href' : 'text',
        field: t.field || 'value', example: t.value,
      };
  }
}

/** Segments with an id or class drop their position, which rarely generalizes. */
const robust = (s: Segment) => (s.id || s.classes.length ? segmentBase(s) : s.raw);

/** Try to generalize `run` (all scrapes) into one element loop. */
function generalizeRun(run: Scrape[]): Stmt | null {
  const paths = run.map((s) => parsePath(s.selector));
  if (paths.some((p) => !p)) return null;
  const ps = paths as Segment[][];
  // k = first segment index at which the paths differ
  const minLen = Math.min(...ps.map((p) => p.length));
  let k = -1;
  for (let i = 0; i < minLen; i++) {
    if (ps.some((p) => p[i].raw !== ps[0][i].raw)) {
      k = i;
      break;
    }
  }
  if (k < 0) return null;
  const base = segmentBase(ps[0][k]);
  if (ps.some((p) => p[k].nth === undefined || segmentBase(p[k]) !== base)) return null;
  // group consecutive scrapes by the item index at k
  const groups: { nth: number; items: { rel: string; s: Scrape }[] }[] = [];
  run.forEach((s, i) => {
    const nth = ps[i][k].nth!;
    const rel = ps[i].slice(k + 1).map(robust).join(' > ');
    const g = groups[groups.length - 1];
    if (g && g.nth === nth) g.items.push({ rel, s });
    else groups.push({ nth, items: [{ rel, s }] });
  });
  if (groups.length < 2) return null;
  if (new Set(groups.map((g) => g.nth)).size !== groups.length) return null;
  const sig = (g: (typeof groups)[0]) => g.items.map((x) => `${x.rel}|${x.s.attr}`).join('\n');
  const pattern = sig(groups[0]);
  if (groups.some((g) => sig(g) !== pattern)) return null;
  const prefix = ps[0].slice(0, k);
  const collection = [...prefix.map(robust), base].join(' > ');
  return {
    id: sid(),
    kind: 'forEachElement',
    collection,
    example: `${groups.length} demonstrated`,
    body: groups[0].items.map(({ rel, s }) => ({
      id: sid(), kind: 'scrape', selector: rel, attr: s.attr, field: s.field, example: s.example,
    })),
  };
}

/** Rule 1 over a flat statement list. */
function generalizeElements(stmts: Stmt[]): Stmt[] {
  const out: Stmt[] = [];
  let i = 0;
  while (i < stmts.length) {
    if (stmts[i].kind !== 'scrape') {
      out.push(stmts[i++]);
      continue;
    }
    let j = i;
    while (j < stmts.length && stmts[j].kind === 'scrape') j++;
    let run = stmts.slice(i, j) as Scrape[];
    // longest generalizable prefix, then continue with the rest
    while (run.length) {
      let done = false;
      for (let len = run.length; len >= 2; len--) {
        const loop = generalizeRun(run.slice(0, len));
        if (loop) {
          out.push(loop);
          run = run.slice(len);
          done = true;
          break;
        }
      }
      if (!done) {
        out.push(run[0]);
        run = run.slice(1);
      }
    }
    i = j;
  }
  return out;
}

/** Structural signature, ignoring ids and examples. */
export function shape(stmts: Stmt[]): string {
  return JSON.stringify(stmts, (k, v) => (k === 'id' || k === 'example' ? undefined : v));
}

/** Rule 2: merge repeated page blocks into a pagination loop. */
function generalizePages(stmts: Stmt[]): Stmt[] {
  // split into blocks at navigating clicks
  type Piece = { block: Stmt[]; nav?: Extract<Stmt, { kind: 'click' }> };
  const pieces: Piece[] = [];
  let cur: Stmt[] = [];
  for (const s of stmts) {
    if (s.kind === 'click' && s.navigates) {
      pieces.push({ block: cur, nav: s });
      cur = [];
    } else cur.push(s);
  }
  pieces.push({ block: cur });

  const out: Stmt[] = [];
  let i = 0;
  while (i < pieces.length) {
    const p = pieces[i];
    const hasLoopOrScrape = p.block.some((s) => s.kind === 'forEachElement' || s.kind === 'scrape');
    if (p.nav && hasLoopOrScrape && i + 1 < pieces.length && shape(pieces[i + 1].block) === shape(p.block)) {
      // absorb following equal blocks reached through the same "next" selector
      let j = i + 1;
      while (j < pieces.length && pieces[j - 1].nav?.selector === p.nav.selector && shape(pieces[j].block) === shape(p.block)) j++;
      out.push({ id: sid(), kind: 'paginate', next: p.nav.selector, maxPages: DEFAULT_MAX_PAGES, body: p.block });
      const last = pieces[j - 1];
      // a trailing nav on the last absorbed block that is *not* the next link is kept
      if (last.nav && last.nav.selector !== p.nav.selector) out.push(last.nav);
      i = j;
      continue;
    }
    out.push(...p.block);
    if (p.nav) out.push(p.nav);
    i++;
  }
  return out;
}

export function synthesizeScript(trace: TraceRow[]): Script {
  let stmts = trace.map(toStmt);
  stmts = generalizeElements(stmts);
  stmts = generalizePages(stmts);
  const usesColumns = stmts.some((s) => s.kind === 'enter' && s.column);
  if (usesColumns) stmts = [{ id: sid(), kind: 'forEachRow', body: stmts }];
  return stmts;
}

/** Visit all statements depth-first. */
export function walk(script: Script, fn: (s: Stmt, depth: number, parents: Stmt[]) => void, depth = 0, parents: Stmt[] = []) {
  for (const s of script) {
    fn(s, depth, parents);
    if ('body' in s) walk(s.body, fn, depth + 1, [...parents, s]);
  }
}
