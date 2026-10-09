// tool_4 execute / modify: runs the generated program (r6) in a throwaway sandbox.
import type { ChartCode, DataSourceChoice, ExecutionRecord, MarkRow, StageName } from '../types';
import { STAGES } from '../types';
import { LIB, LIB_NAMES, type Scale, type SvgNode } from './runtime';
import { readMarks } from './svg';

const CAPTURE = ['svg', 'data', 'x', 'y', 'color', 'size', 'marks', 'points'];

interface Sandbox {
  vars: Record<string, unknown>;
}

function run(code: ChartCode, rows: Record<string, string>[], until: StageName): Sandbox {
  const idx = STAGES.indexOf(until);
  const body = code.stages.filter((s) => STAGES.indexOf(s.name) <= idx).map((s) => s.code).join('\n');
  const capture = `return {${CAPTURE.map((n) => `${n}: typeof ${n} === "undefined" ? undefined : ${n}`).join(', ')}};`;
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  const fn = new Function(...LIB_NAMES, 'input', `"use strict";\n${body}\n${capture}`);
  const vars = fn(...LIB_NAMES.map((n) => LIB[n]), { rows }) as Record<string, unknown>;
  return { vars };
}

/** tool_4 modify: discard the sandbox so the next execution starts from a clean state. */
export function disposeSandbox(sb: Sandbox | null): null {
  if (sb) for (const k of Object.keys(sb.vars)) delete sb.vars[k];
  return null;
}

function describe(name: string, v: unknown): { name: string; kind: string; value: string } | null {
  if (v === undefined) return null;
  if (typeof v === 'function' && 'type' in (v as object)) {
    const s = v as Scale;
    const bw = s.type === 'band' ? `, bandwidth ${s.bandwidth()}` : '';
    return { name, kind: `${s.type} scale`, value: `domain ${JSON.stringify(s.domain())} → range ${JSON.stringify(s.range())}${bw}` };
  }
  if (Array.isArray(v)) {
    return { name, kind: `array (${v.length})`, value: JSON.stringify(v.slice(0, 3)).slice(0, 300) + (v.length > 3 ? ' …' : '') };
  }
  if (v && typeof v === 'object' && 'tag' in v && 'count' in v) {
    const n = v as SvgNode;
    return { name, kind: `<${n.tag}> node`, value: `${n.count()} descendant elements${n.attrs.class ? ` (class “${n.attrs.class}”)` : ''}` };
  }
  return { name, kind: typeof v, value: JSON.stringify(v) };
}

/** P3: execute up to (and including) the chosen stage -> r13 execution record. */
export function executeUntil(code: ChartCode, rows: Record<string, string>[], stage: StageName): ExecutionRecord {
  let sb: Sandbox | null = null;
  try {
    sb = run(code, rows, stage);
    const fields = CAPTURE.map((n) => describe(n, sb!.vars[n])).filter((f): f is NonNullable<typeof f> => !!f);
    return { stage, ok: true, fields };
  } catch (e) {
    return { stage, ok: false, error: (e as Error).message, fields: [] };
  } finally {
    sb = disposeSandbox(sb);
  }
}

/** Full run -> rendered SVG text (used for r11 preview and for P5). */
export function executeToSvg(code: ChartCode, rows: Record<string, string>[]): string {
  const sb = run(code, rows, 'marks');
  const svg = sb.vars.svg as SvgNode | undefined;
  if (!svg) throw new Error('The program did not create an svg.');
  const text = svg.toString();
  disposeSandbox(sb);
  return text;
}

/**
 * Data recovered from the chart: invert the program's own scales on the mark geometry of r5.
 * Mark attributes are found from the program's marks stage (e.g. `cx: x(d["hp"])`).
 */
export function recoverData(code: ChartCode, marks: MarkRow[]): Record<string, string>[] {
  const sb = run(code, [], 'scales');
  const marksCode = code.stages.find((s) => s.name === 'marks')?.code ?? '';
  const bindings: { attr: string; scale: string; field: string }[] = [];
  for (const m of marksCode.matchAll(/(?:^|\s)"?([\w-]+)"?: (\w+)\(d\["([^"]*)"\]\)/gm)) bindings.push({ attr: m[1], scale: m[2], field: m[3] });
  const vertex = marksCode.match(/\[x\(d\["([^"]*)"\]\), y\(d\["([^"]*)"\]\)\]/);
  if (vertex) bindings.push({ attr: 'cx', scale: 'x', field: vertex[1] }, { attr: 'cy', scale: 'y', field: vertex[2] });
  const rows = marks.map((m) => {
    const row: Record<string, string> = {};
    for (const b of bindings) {
      const s = sb.vars[b.scale] as Scale | undefined;
      if (typeof s !== 'function') continue;
      let px: number | string;
      if (b.attr === 'fill' || b.attr === 'stroke') px = m.fill;
      else if (b.attr === 'width') px = m.x + m.width;
      else if (b.attr === 'x' && s.type !== 'band') px = m.cx;
      else if (b.attr === 'y' && s.type === 'band') px = m.y;
      else px = (m as unknown as Record<string, number>)[b.attr];
      let v = s.invert(px);
      if (s.type === 'time') v = new Date(Math.round(Number(v) / 864e5) * 864e5).toISOString().slice(0, 10);
      else if (typeof v === 'number') v = Math.round(v * 1000) / 1000;
      row[b.field] = String(v);
    }
    return row;
  });
  disposeSandbox(sb);
  return rows;
}

/** P5: tool_4 execute with the chosen data source -> r5_2 reproduced mark table. */
export function executeForMarks(code: ChartCode, source: DataSourceChoice, datasetRows: Record<string, string>[], sourceMarks: MarkRow[]): { svg: string; marks: MarkRow[]; rows: Record<string, string>[] } {
  const rows = source === 'dataset' ? datasetRows : recoverData(code, sourceMarks);
  const svg = executeToSvg(code, rows);
  return { svg, marks: readMarks(svg, rows.length), rows };
}
