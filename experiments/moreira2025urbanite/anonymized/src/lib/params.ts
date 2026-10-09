// tool_1 extract / modify (P9): user-tunable literal parameters in SQL code.
// A literal counts as a parameter when it is compared against (=, <>, <, >, LIKE, BETWEEN … AND …),
// listed in IN (…), or used as LIMIT/OFFSET. Format strings and arithmetic constants are ignored.
import type { Param } from '../../shared/types.ts';

const OP_BEFORE = /(?:("?[A-Za-z_][\w."]*"?|\))\s*)?(<>|!=|>=|<=|=|<|>|\bnot\s+like|\blike|\bbetween|\bin\s*\()\s*$/i;
const KW_BEFORE = /\b(limit|offset)\s*$/i;

export function extractParams(sql: string): Param[] {
  const params: Param[] = [];
  const re = /--[^\n]*|\/\*[\s\S]*?\*\/|"(?:[^"]|"")*"|'((?:[^']|'')*)'|(?<![A-Za-z_0-9.])(-?\d+(?:\.\d+)?)(?![A-Za-z_0-9])/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(sql))) {
    if (m[1] === undefined && m[2] === undefined) continue;
    const name = paramName(sql, m.index, params);
    if (!name) continue;
    const kind = m[1] !== undefined ? 'string' : 'number';
    const value = kind === 'string' ? m[1].replace(/''/g, "'") : m[2];
    params.push({ name, kind, value, start: m.index, end: m.index + m[0].length });
  }
  const counts = new Map<string, number>();
  return params.map((p) => {
    const n = (counts.get(p.name) ?? 0) + 1;
    counts.set(p.name, n);
    return n > 1 ? { ...p, name: `${p.name} #${n}` } : p;
  });
}

/** Name the literal at `at`, or return null when it is not a tunable parameter. */
function paramName(sql: string, at: number, previous: Param[]): string | null {
  const before = sql.slice(Math.max(0, at - 80), at).replace(/--[^\n]*\n/g, ' ');
  const kw = before.match(KW_BEFORE);
  if (kw) return kw[1].toUpperCase();
  const op = before.match(OP_BEFORE);
  if (op) {
    const col = (op[1] ?? '').replace(/"/g, '');
    const o = op[2].replace(/\s+/g, ' ').replace(/\s*\($/, '').toUpperCase();
    return col && col !== ')' ? `${col} ${o}` : o;
  }
  // second bound of BETWEEN … AND …
  const between = before.match(/("?[A-Za-z_][\w."]*"?)\s+between\s+(?:'(?:[^']|'')*'|-?\d+(?:\.\d+)?)\s+and\s*$/i);
  if (between) return `${between[1].replace(/"/g, '')} BETWEEN (upper)`;
  // further items of an IN ( … ) list
  const inList = before.match(/("?[A-Za-z_][\w."]*"?)?\s*\bin\s*\(([^()]*),\s*$/i);
  if (inList && previous.length) return `${(inList[1] ?? '').replace(/"/g, '')} IN`.trim();
  return null;
}

/** r16 + r21_2 → r16_4: substitute edited values back into the code. */
export function applyParams(sql: string, params: Param[]): string {
  let out = sql;
  for (const p of [...params].sort((a, b) => b.start - a.start)) {
    let lit: string;
    if (p.kind === 'number') {
      if (!/^-?\d+(\.\d+)?$/.test(p.value.trim())) throw new Error(`"${p.name}" must be a number`);
      lit = p.value.trim();
    } else lit = `'${p.value.replace(/'/g, "''")}'`;
    out = out.slice(0, p.start) + lit + out.slice(p.end);
  }
  return out;
}
