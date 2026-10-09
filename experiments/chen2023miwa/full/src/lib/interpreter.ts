// tool_4: web automation interpreter with step-through debugging.
// `execute` is an async generator that yields one step_result per executed statement (and per loop
// iteration), so the debugger can run one statement at a time (next_step) and "Run all"
// (run_request) simply drains it.
import type { Program, Stmt } from './dsl.ts';
import { absPath } from './resolve.ts';
import { TableBuilder, inputColumnName } from './table.ts';
import type { InputData } from './types.ts';
import { evaluateOne, textOf } from './xpath.ts';

/** The browser the interpreter drives (the iframe in the app, jsdom in tests). */
export interface Driver {
  doc(): Document;
  url(): string;
  goto(url: string): Promise<void>;
  click(el: Element): Promise<void>;
  back(): Promise<void>;
  enter(el: Element, text: string): void;
}

/** step_result: the result of executing one statement. */
export interface StepResult {
  n: number;
  stmtId: string;
  op: 'goto' | 'scrape' | 'click' | 'enter' | 'goBack' | 'iterate' | 'iterate-row' | 'next-page' | 'last-page';
  xpath?: string;
  value?: string;
  column?: string;
  ok: boolean;
  error?: string;
  url: string;
  bindings: Record<string, string>;
  row: number | null;
}

export const MAX_ITEMS = 500;
export const MAX_PAGES = 50;

export async function* execute(
  program: Program,
  driver: Driver,
  input: InputData | null,
  output: TableBuilder = new TableBuilder(),
): AsyncGenerator<StepResult, void, void> {
  let n = 0;
  const bindings = new Map<string, string>();
  let row: number | null = null;

  const result = (s: Stmt, op: StepResult['op'], extra: Partial<StepResult> = {}): StepResult => ({
    n: ++n,
    stmtId: s.id,
    op,
    ok: true,
    url: driver.url(),
    bindings: Object.fromEntries(bindings),
    row,
    ...extra,
  });

  async function* run(stmts: Stmt[]): AsyncGenerator<StepResult, void, void> {
    for (const s of stmts) {
      switch (s.kind) {
        case 'goto':
          await driver.goto(s.url);
          yield result(s, 'goto', { value: s.url });
          break;
        case 'goBack':
          await driver.back();
          yield result(s, 'goBack');
          break;
        case 'scrape': {
          const xpath = absPath(s.sel, bindings);
          const el = evaluateOne(driver.doc(), xpath);
          if (!el) {
            output.add(s.column, '');
            yield result(s, 'scrape', { xpath, column: s.column, ok: false, error: 'element not found' });
          } else {
            const value = textOf(el);
            output.add(s.column, value);
            yield result(s, 'scrape', { xpath, column: s.column, value });
          }
          break;
        }
        case 'click': {
          const xpath = absPath(s.sel, bindings);
          const el = evaluateOne(driver.doc(), xpath);
          const res = result(s, 'click', el ? { xpath } : { xpath, ok: false, error: 'element not found' });
          if (el) await driver.click(el);
          yield res;
          break;
        }
        case 'enter': {
          const xpath = absPath(s.sel, bindings);
          const el = evaluateOne(driver.doc(), xpath);
          const src = s.source;
          let value = '';
          if (src.type === 'literal') value = src.text;
          else {
            const r = src.row ?? row;
            value = r !== null ? input?.rows[r]?.[src.column] ?? '' : '';
            output.add(inputColumnName(src.column), value, true);
          }
          if (el) driver.enter(el, value);
          yield result(s, 'enter', el ? { xpath, value } : { xpath, value, ok: false, error: 'element not found' });
          break;
        }
        case 'foreach': {
          const coll = absPath(s.collection, bindings);
          for (let i = s.start; i < s.start + MAX_ITEMS; i++) {
            const inst = `${coll}[${i}]`;
            if (!evaluateOne(driver.doc(), inst)) break;
            bindings.set(s.var, inst);
            yield result(s, 'iterate', { xpath: inst, value: `${s.var} #${i}` });
            yield* run(s.body);
          }
          bindings.delete(s.var);
          break;
        }
        case 'foreachRow': {
          const saved = row;
          const rows = input?.rows.length ?? 0;
          for (let r = s.start; r < rows; r++) {
            row = r;
            yield result(s, 'iterate-row', { value: `input row ${r + 1}` });
            yield* run(s.body);
          }
          row = saved;
          break;
        }
        case 'paginate': {
          for (let page = 1; page <= MAX_PAGES; page++) {
            yield* run(s.body);
            const xpath = absPath(s.next, bindings);
            const next = evaluateOne(driver.doc(), xpath);
            if (!next) {
              yield result(s, 'last-page', { xpath, value: `stopped after page ${page}` });
              break;
            }
            await driver.click(next);
            yield result(s, 'next-page', { xpath, value: `page ${page + 1}` });
          }
          break;
        }
      }
    }
  }

  yield* run(program.body);
}
