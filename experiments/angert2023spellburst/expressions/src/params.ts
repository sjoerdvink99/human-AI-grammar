// Deterministic parameter tools for P5, P6, P7.
import type { GlobalVar } from './types';

const SEMANTIC_RE = /(\/\/ @semantic-begin\s*\n\s*const\s+SEMANTIC\s*=\s*)(\{[\s\S]*?\})(;?\s*\n\s*\/\/ @semantic-end)/;

/** Read the current values from the parameterized code's SEMANTIC block. */
export function readSemanticValues(code: string): Record<string, number> | null {
  const m = code.match(SEMANTIC_RE);
  if (!m) return null;
  try {
    return JSON.parse(m[2]);
  } catch {
    return null;
  }
}

/** `[tool_1 modify]` (P5): write semantic_parameter_values into parameterized_code. */
export function setSemanticValues(code: string, values: Record<string, number>): string {
  return code.replace(SEMANTIC_RE, (_all, a: string, _obj: string, b: string) => `${a}${JSON.stringify(values)}${b}`);
}

// Top-level (unindented) numeric declarations: `let size = 40;`
const GLOBAL_RE = /^(let|var|const)\s+([A-Za-z_$][\w$]*)\s*=\s*(-?\d+(?:\.\d+)?)\s*;?\s*(\/\/.*)?$/;

/** `[tool_1 extract]` (P6): global_variables from parameterized_code. */
export function extractGlobals(code: string): GlobalVar[] {
  const out: GlobalVar[] = [];
  code.split('\n').forEach((line, i) => {
    const m = line.match(GLOBAL_RE);
    if (m && m[2] !== 'SEMANTIC') out.push({ name: m[2], value: Number(m[3]), line: i, isInt: !m[3].includes('.') });
  });
  return out;
}

/** `[tool_1 translate]` (P6): slider range for one global variable. */
export function globalRange(v: GlobalVar): { min: number; max: number; step: number } {
  const mag = Math.abs(v.value) || (v.isInt ? 10 : 1);
  const min = v.value < 0 ? -mag * 3 : 0;
  const max = v.value < 0 ? 0 : mag * 3;
  const step = v.isInt ? 1 : Math.max(0.001, +(mag / 100).toPrecision(1));
  return { min: Math.min(min, v.value), max: Math.max(max, v.value), step };
}

/** `[tool_1 modify]` (P7): write global_parameter_values into parameterized_code. */
export function setGlobalValues(code: string, values: Record<string, number>): string {
  return code
    .split('\n')
    .map((line) => {
      const m = line.match(GLOBAL_RE);
      if (!m || !(m[2] in values)) return line;
      return line.replace(/=\s*-?\d+(?:\.\d+)?/, `= ${values[m[2]]}`);
    })
    .join('\n');
}
