import type { Cell, CellOutput, Notebook } from './types';

// Converts an nbformat-4 .ipynb JSON document into the app's Notebook representation.

const text = (v: unknown): string => (Array.isArray(v) ? v.join('') : typeof v === 'string' ? v : '');
// eslint-disable-next-line no-control-regex
const stripAnsi = (s: string) => s.replace(/\u001b\[[0-9;]*m/g, '');

function convertOutput(o: any): CellOutput | null {
  if (o.output_type === 'stream') return { kind: 'text', text: stripAnsi(text(o.text)) };
  if (o.output_type === 'error') return { kind: 'text', text: stripAnsi(`${o.ename}: ${o.evalue}`) };
  const data = o.data ?? {};
  if (data['image/png']) return { kind: 'image', mime: 'image/png', data: text(data['image/png']).replace(/\s/g, '') };
  if (data['image/jpeg']) return { kind: 'image', mime: 'image/jpeg', data: text(data['image/jpeg']).replace(/\s/g, '') };
  if (data['image/svg+xml']) return { kind: 'image', mime: 'image/svg+xml', data: text(data['image/svg+xml']) };
  if (data['text/html'] && /<table/i.test(text(data['text/html']))) return { kind: 'table', html: text(data['text/html']) };
  if (data['text/plain']) return { kind: 'text', text: stripAnsi(text(data['text/plain'])) };
  return null;
}

export function parseIpynb(json: any, name: string): Notebook {
  if (!json || !Array.isArray(json.cells)) throw new Error('Not a Jupyter notebook (missing cells)');
  const cells: Cell[] = json.cells
    .filter((c: any) => c.cell_type === 'code' || c.cell_type === 'markdown')
    .map((c: any, i: number) => ({
      id: typeof c.id === 'string' && c.id ? c.id : `cell-${i}`,
      type: c.cell_type,
      source: text(c.source),
      outputs: c.cell_type === 'code' ? (c.outputs ?? []).map(convertOutput).filter(Boolean) : [],
      executionCount: c.execution_count ?? null,
    }));
  return { name, cells };
}
