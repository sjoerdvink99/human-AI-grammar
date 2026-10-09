// script: the web automation language (formal). AST, traversal and pretty printing.
import type { EnterSource, Step } from './types.ts';
import { stepsToXPath } from './xpath.ts';

/** An element path, absolute (root null) or relative to a loop variable. */
export interface Selector {
  root: string | null;
  steps: Step[];
}

interface Base { id: string; traceIds: string[] }

export type Stmt =
  | (Base & { kind: 'goto'; url: string })
  | (Base & { kind: 'scrape'; sel: Selector; column: string })
  | (Base & { kind: 'click'; sel: Selector })
  | (Base & { kind: 'enter'; sel: Selector; source: EnterSource })
  | (Base & { kind: 'goBack' })
  | (Base & { kind: 'foreach'; var: string; collection: Selector; start: number; body: Stmt[] })
  | (Base & { kind: 'foreachRow'; start: number; body: Stmt[] })
  | (Base & { kind: 'paginate'; next: Selector; body: Stmt[] });

export interface Program { body: Stmt[] }

export function children(s: Stmt): Stmt[] {
  return s.kind === 'foreach' || s.kind === 'foreachRow' || s.kind === 'paginate' ? s.body : [];
}

export function walk(stmts: Stmt[], fn: (s: Stmt, parents: Stmt[]) => void, parents: Stmt[] = []): void {
  for (const s of stmts) {
    fn(s, parents);
    walk(children(s), fn, [...parents, s]);
  }
}

export function findStmt(p: Program, id: string): { stmt: Stmt; parents: Stmt[] } | null {
  let found: { stmt: Stmt; parents: Stmt[] } | null = null;
  walk(p.body, (s, parents) => {
    if (s.id === id) found = { stmt: s, parents };
  });
  return found;
}

export function selectorText(sel: Selector): string {
  return sel.root ? `${sel.root}${sel.steps.length ? '/' : ''}${stepsToXPath(sel.steps, true).replace(/^\.\/?/, '')}` : stepsToXPath(sel.steps);
}

function sourceText(src: EnterSource): string {
  if (src.type === 'literal') return JSON.stringify(src.text);
  return src.row === null ? `row["${src.column}"]` : `input[${src.row}]["${src.column}"]`;
}

export interface ScriptLine { stmtId: string | null; depth: number; text: string }

/** Pretty-print the program, one line per statement (closing braces carry no statement id). */
export function printProgram(p: Program): ScriptLine[] {
  const lines: ScriptLine[] = [];
  const emit = (stmts: Stmt[], depth: number) => {
    for (const s of stmts) {
      switch (s.kind) {
        case 'goto': lines.push({ stmtId: s.id, depth, text: `goto("${s.url}")` }); break;
        case 'scrape': lines.push({ stmtId: s.id, depth, text: `scrape(${selectorText(s.sel)}) -> "${s.column}"` }); break;
        case 'click': lines.push({ stmtId: s.id, depth, text: `click(${selectorText(s.sel)})` }); break;
        case 'enter': lines.push({ stmtId: s.id, depth, text: `enter(${selectorText(s.sel)}, ${sourceText(s.source)})` }); break;
        case 'goBack': lines.push({ stmtId: s.id, depth, text: 'goBack()' }); break;
        case 'foreach':
          lines.push({ stmtId: s.id, depth, text: `foreach ${s.var} in ${selectorText(s.collection)} from ${s.start} {` });
          emit(s.body, depth + 1);
          lines.push({ stmtId: null, depth, text: '}' });
          break;
        case 'foreachRow':
          lines.push({ stmtId: s.id, depth, text: `foreachRow row in input from ${s.start} {` });
          emit(s.body, depth + 1);
          lines.push({ stmtId: null, depth, text: '}' });
          break;
        case 'paginate':
          lines.push({ stmtId: s.id, depth, text: `paginate(next = ${selectorText(s.next)}) {` });
          emit(s.body, depth + 1);
          lines.push({ stmtId: null, depth, text: '}' });
          break;
      }
    }
  };
  emit(p.body, 0);
  return lines;
}

export function programToString(p: Program): string {
  return printProgram(p).map((l) => '  '.repeat(l.depth) + l.text).join('\n');
}
