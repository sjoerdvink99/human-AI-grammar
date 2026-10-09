// tool_2: Vega-Lite compiler + renderer helpers used by every chart view and the editor.
import embed, { type Result } from 'vega-embed';
import * as vl from 'vega-lite';
import type { View } from 'vega';

export interface CompilerLog { level: 'error' | 'warn' | 'info'; message: string }
export interface DatasetInfo { name: string; rows: number; columns: string[]; sample: Record<string, unknown>[] }
export interface CompilerFeedback { logs: CompilerLog[]; dataflow: DatasetInfo[]; vegaSpec?: unknown }

export const loaderOptions = { baseURL: '/' };

/** Compile a Vega-Lite spec text, capturing compiler logs. */
export function compileSpec(text: string): { spec?: object; vega?: { data?: { name: string }[] }; logs: CompilerLog[] } {
  const logs: CompilerLog[] = [];
  let spec: object;
  try { spec = JSON.parse(text); } catch (e) { return { logs: [{ level: 'error', message: `JSON: ${(e as Error).message}` }] }; }
  const logger = {
    level: () => logger,
    warn: (...a: unknown[]) => { logs.push({ level: 'warn', message: a.join(' ') }); return logger; },
    info: (...a: unknown[]) => { logs.push({ level: 'info', message: a.join(' ') }); return logger; },
    debug: () => logger,
    error: (...a: unknown[]) => { logs.push({ level: 'error', message: a.join(' ') }); return logger; },
  };
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const out = vl.compile(spec as any, { logger: logger as any });
    return { spec, vega: out.spec as { data?: { name: string }[] }, logs };
  } catch (e) {
    logs.push({ level: 'error', message: (e as Error).message });
    return { spec, logs };
  }
}

export async function render(el: HTMLElement, text: string): Promise<{ result?: Result; feedback: CompilerFeedback }> {
  const c = compileSpec(text);
  if (!c.spec || c.logs.some((l) => l.level === 'error')) { el.innerHTML = ''; return { feedback: { logs: c.logs, dataflow: [] } }; }
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = await embed(el, c.spec as any, { actions: false, renderer: 'svg', loader: loaderOptions } as any);
    await result.view.runAsync();
    return { result, feedback: { logs: c.logs, dataflow: dataflowOf(result.view, c.vega), vegaSpec: c.vega } };
  } catch (e) {
    el.innerHTML = '';
    return { feedback: { logs: [...c.logs, { level: 'error', message: `Runtime: ${(e as Error).message}` }], dataflow: [] } };
  }
}

function dataflowOf(view: View, vega?: { data?: { name: string }[] }): DatasetInfo[] {
  return (vega?.data ?? []).map(({ name }) => {
    let rows: Record<string, unknown>[] = [];
    try { rows = view.data(name) as Record<string, unknown>[]; } catch { /* not materialized */ }
    const columns = Array.from(new Set(rows.slice(0, 50).flatMap((r) => Object.keys(r))));
    return { name, rows: rows.length, columns, sample: rows.slice(0, 5) };
  });
}
