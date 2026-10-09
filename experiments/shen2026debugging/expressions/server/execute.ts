// tool_2 execute: compile a Vega-Lite spec and render it to SVG, collecting compiler feedback.
import * as vega from 'vega';
import * as vl from 'vega-lite';
import type { ExecResult } from '../shared/types.js';

const DATA_BASE = process.env.SYSTEMX_DATA_BASE || 'https://cdn.jsdelivr.net/npm/vega-datasets@2/';

function collectingLogger(errors: string[], warnings: string[]) {
  let lvl = 2;
  const logger = {
    level(l?: number) {
      if (l === undefined) return lvl as any;
      lvl = l;
      return logger as any;
    },
    error(...a: unknown[]) {
      errors.push(a.map(String).join(' '));
      return logger as any;
    },
    warn(...a: unknown[]) {
      warnings.push(a.map(String).join(' '));
      return logger as any;
    },
    info() {
      return logger as any;
    },
    debug() {
      return logger as any;
    },
  };
  return logger;
}

export async function executeSpec(specText: string, timeoutMs = 15_000): Promise<ExecResult> {
  const errors: string[] = [];
  const warnings: string[] = [];
  let spec: unknown;
  try {
    spec = JSON.parse(specText);
  } catch (e) {
    return { ok: false, svg: null, errors: [`JSON parse error: ${(e as Error).message}`], warnings };
  }
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    return { ok: false, svg: null, errors: ['Spec must be a JSON object.'], warnings };
  }
  try {
    const logger = collectingLogger(errors, warnings);
    const compiled = vl.compile(spec as vl.TopLevelSpec, { logger: logger as any });
    const loader = vega.loader({ baseURL: DATA_BASE });
    const view = new vega.View(vega.parse(compiled.spec), {
      renderer: 'none',
      loader,
      logger: logger as any,
      logLevel: vega.Warn,
    });
    const svg = await Promise.race([
      view.toSVG(),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error('render timed out')), timeoutMs)),
    ]);
    view.finalize();
    return { ok: errors.length === 0, svg, errors, warnings };
  } catch (e) {
    errors.push((e as Error).message);
    return { ok: false, svg: null, errors, warnings };
  }
}
