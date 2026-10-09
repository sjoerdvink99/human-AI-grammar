/**
 * tool_1 deterministic code for global variables (processes 5, 6, 7).
 *  - extractGlobals: (parameterized_code) -[tool_1 extract]-> (global_variables)
 *  - setGlobalValue: (code + parameter_values) -[tool_1 modify]-> (code_next)
 * Only top-level `let/var/const name = <number>;` declarations are treated as globals.
 */

export interface GlobalVar {
  name: string;
  value: number;
  isInt: boolean;
  line: number; // 0-based line index
  comment?: string;
}

const DECL = /^\s*(let|var|const)\s+([A-Za-z_$][\w$]*)\s*=\s*(-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?)\s*;?\s*(?:\/\/\s*(.*))?$/;

/** Returns, for each line, the brace depth at the start of the line (ignores strings/comments). */
function lineDepths(code: string): number[] {
  const depths: number[] = [];
  let depth = 0;
  let inBlockComment = false;
  for (const line of code.split('\n')) {
    depths.push(depth);
    let quote: string | null = null;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      const n = line[i + 1];
      if (inBlockComment) {
        if (c === '*' && n === '/') { inBlockComment = false; i++; }
        continue;
      }
      if (quote) {
        if (c === '\\') { i++; continue; }
        if (c === quote) quote = null;
        continue;
      }
      if (c === '/' && n === '/') break;
      if (c === '/' && n === '*') { inBlockComment = true; i++; continue; }
      if (c === '"' || c === "'" || c === '`') { quote = c; continue; }
      if (c === '{') depth++;
      else if (c === '}') depth = Math.max(0, depth - 1);
    }
  }
  return depths;
}

export function extractGlobals(code: string): GlobalVar[] {
  const lines = code.split('\n');
  const depths = lineDepths(code);
  const seen = new Set<string>();
  const vars: GlobalVar[] = [];
  lines.forEach((line, i) => {
    if (depths[i] !== 0) return;
    const m = DECL.exec(line);
    if (!m || seen.has(m[2])) return;
    seen.add(m[2]);
    vars.push({
      name: m[2],
      value: Number(m[3]),
      isInt: !/[.e]/.test(m[3]),
      line: i,
      comment: m[4]?.trim() || undefined,
    });
  });
  return vars;
}

export function formatNumber(value: number, isInt: boolean): string {
  if (isInt) return String(Math.round(value));
  const s = value.toFixed(3);
  // keep at least one decimal so the literal stays a float
  return s.replace(/0+$/, '').replace(/\.$/, '.0');
}

export function setGlobalValue(code: string, name: string, value: number): string {
  const g = extractGlobals(code).find((v) => v.name === name);
  if (!g) return code;
  const lines = code.split('\n');
  const literal = formatNumber(value, g.isInt);
  lines[g.line] = lines[g.line].replace(
    new RegExp(`^(\\s*(?:let|var|const)\\s+${name.replace(/\$/g, '\\$')}\\s*=\\s*)(-?(?:\\d+\\.?\\d*|\\.\\d+)(?:e-?\\d+)?)`),
    `$1${literal}`,
  );
  return lines.join('\n');
}

/** Default slider range for a global without an explicit range. */
export function defaultRange(v: GlobalVar): { min: number; max: number; step: number } {
  let min: number, max: number;
  if (v.value === 0) { min = 0; max = v.isInt ? 10 : 1; }
  else if (v.value > 0) { min = 0; max = v.value * 3; }
  else { min = v.value * 3; max = -v.value * 3; }
  if (v.isInt) { min = Math.floor(min); max = Math.max(Math.ceil(max), min + 1); }
  const step = v.isInt ? 1 : (max - min) / 200;
  return { min, max, step };
}
