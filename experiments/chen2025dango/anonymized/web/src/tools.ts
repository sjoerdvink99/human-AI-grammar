// Deterministic tools that run in the browser.
//   tool_1 extract / compose, tool_3 translate, tool_5 extract / select
import type { Answer, ExampleTable, Intermediate, Lineage, LineageNode, OutputSpec, Table } from './types';

// ---- CSV parsing (loading r1) ----
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((x) => x !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x !== '')) rows.push(row);
  return rows;
}

export function tableFromCsv(name: string, csv: string): Table {
  const [header = [], ...body] = parseCsv(csv);
  const columns = header.map((h, i) => h.trim() || `column_${i + 1}`);
  return { name, csv, columns, rows: body.map((r) => Object.fromEntries(columns.map((c, i) => [c, r[i] ?? '']))) };
}

export function safeTableName(fileName: string, taken: string[]): string {
  let base = fileName.replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').toLowerCase() || 'table';
  if (/^\d/.test(base)) base = `t_${base}`;
  let name = base, n = 2;
  while (taken.includes(name)) name = `${base}_${n++}`;
  return name;
}

// ---- tool_1 extract: r2* -> r3* ----
function inferType(values: string[]): OutputSpec['columns'][number]['type'] {
  const v = values.map((x) => x.trim()).filter(Boolean);
  if (!v.length) return 'unknown';
  if (v.every((x) => /^-?\d+(\.\d+)?$/.test(x.replace(/,/g, '')))) return 'number';
  if (v.every((x) => /^(true|false|yes|no)$/i.test(x))) return 'boolean';
  if (v.every((x) => /^\d{4}-\d{2}(-\d{2})?/.test(x) || !Number.isNaN(Date.parse(x)) && /[-/]/.test(x))) return 'date';
  return 'text';
}

export function extractOutputSpecs(examples: ExampleTable[]): OutputSpec[] {
  return examples
    .filter((e) => e.columns.some((c) => c.trim()))
    .map((e) => ({
      name: e.name || 'result',
      columns: e.columns.map((c, i) => ({ c: c.trim(), i })).filter(({ c }) => c).map(({ c, i }) => {
        const values = e.rows.map((r) => r[i] ?? '').filter((x) => x.trim());
        return { name: c, type: inferType(values), examples: values.slice(0, 3) };
      }),
    }));
}

// ---- tool_1 compose: r5 + r7* -> r5 ----
export function composeAnswers(context: string, answers: Answer[]): string {
  const lines = answers.filter((a) => a.answer.trim()).map((a) => `- ${a.question} → ${a.answer.trim()}`);
  if (!lines.length) return context;
  const header = 'Clarifications:';
  const base = context.trimEnd();
  return base.includes(header) ? `${base}\n${lines.join('\n')}` : `${base ? base + '\n\n' : ''}${header}\n${lines.join('\n')}`;
}

// ---- tool_3 translate: r10 -> r12 ----
export function codeToExplanation(code: string): string {
  const steps = [...code.matchAll(/^\s*#\s*Step\s+(\d+)\s*:\s*(.+)$/gm)].map((m) => m[2].trim());
  return steps.map((s, i) => `${i + 1}. ${s}`).join('\n');
}

// ---- tool_5 extract: r15* -> r16 ----
export function extractLineage(intermediates: Intermediate[]): Lineage {
  const nodes: LineageNode[] = [];
  const latest = new Map<string, string>();
  const edges: Lineage['edges'] = [];
  intermediates.forEach((t, index) => {
    const id = `n${index}`;
    const parents = t.inputs.map((i) => latest.get(i)).filter((p): p is string => !!p);
    const depth = parents.length ? Math.max(...parents.map((p) => nodes.find((n) => n.id === p)!.depth)) + 1 : 0;
    nodes.push({ id, label: t.name, step: t.step, description: t.description, source: !!t.source, index, depth });
    parents.forEach((p) => edges.push({ from: p, to: id }));
    latest.set(t.name, id);
  });
  return { nodes, edges };
}

// ---- tool_5 select: r15* + r16 + r17 -> r18 ----
export function selectTable(intermediates: Intermediate[], lineage: Lineage, selectedNode: string): Intermediate | null {
  const node = lineage.nodes.find((n) => n.id === selectedNode);
  return node ? intermediates[node.index] ?? null : null;
}
