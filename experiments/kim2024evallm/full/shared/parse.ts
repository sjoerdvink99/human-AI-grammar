// tool_1: parsing uploaded files into dataset_inputs and uploaded_inputs/uploaded_outputs.

/** Minimal RFC-4180 CSV parser (quoted fields, escaped quotes, newlines in quotes). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

const INPUT_KEYS = ['input', 'text', 'prompt', 'source', 'document'];

function pick(obj: Record<string, unknown>, keys: string[]): string | undefined {
  const lowered = Object.fromEntries(Object.entries(obj).map(([k, v]) => [k.toLowerCase(), v]));
  for (const k of keys) if (typeof lowered[k] === 'string') return lowered[k] as string;
  return undefined;
}

/** dataset_inputs from .txt (one per line), .csv (column `input`/`text` or first column), .json/.jsonl. */
export function parseDatasetFile(filename: string, content: string): string[] {
  const name = filename.toLowerCase();
  let items: string[];
  if (name.endsWith('.json') || name.endsWith('.jsonl')) {
    const records = name.endsWith('.jsonl')
      ? content.split(/\r?\n/).filter((l) => l.trim()).map((l) => JSON.parse(l))
      : JSON.parse(content);
    if (!Array.isArray(records)) throw new Error('JSON must be an array of strings or objects');
    items = records.map((r) => (typeof r === 'string' ? r : pick(r, INPUT_KEYS) ?? JSON.stringify(r)));
  } else if (name.endsWith('.csv')) {
    const rows = parseCsv(content);
    if (!rows.length) return [];
    const header = rows[0].map((h) => h.trim().toLowerCase());
    const col = header.findIndex((h) => INPUT_KEYS.includes(h));
    items = col >= 0 ? rows.slice(1).map((r) => r[col] ?? '') : rows.map((r) => r[0]);
  } else {
    items = content.split(/\r?\n/);
  }
  return items.map((s) => s.trim()).filter(Boolean);
}

export interface UploadedPair {
  input: string;
  outputA: string;
  outputB: string;
}

const A_KEYS = ['output_a', 'outputa', 'output a', 'a', 'model_a', 'response_a'];
const B_KEYS = ['output_b', 'outputb', 'output b', 'b', 'model_b', 'response_b'];

/** uploaded_inputs + uploaded_outputs from .csv or .json with columns input, output_a, output_b. */
export function parseUploadedPairs(filename: string, content: string): UploadedPair[] {
  let records: Record<string, unknown>[];
  if (filename.toLowerCase().endsWith('.json')) {
    const parsed = JSON.parse(content);
    if (!Array.isArray(parsed)) throw new Error('JSON must be an array of objects');
    records = parsed;
  } else {
    const rows = parseCsv(content);
    const header = rows[0]?.map((h) => h.trim()) ?? [];
    records = rows.slice(1).map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ''])));
  }
  const pairs = records.map((r) => ({
    input: pick(r, INPUT_KEYS) ?? '',
    outputA: pick(r, A_KEYS) ?? '',
    outputB: pick(r, B_KEYS) ?? '',
  }));
  const valid = pairs.filter((p) => p.input.trim() && p.outputA.trim() && p.outputB.trim());
  if (!valid.length) throw new Error('No rows with input, output_a and output_b found');
  return valid;
}
