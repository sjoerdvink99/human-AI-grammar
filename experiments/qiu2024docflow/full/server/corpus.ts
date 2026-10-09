// corpus: uploaded CSV tables, stored on disk so pipelines can reference them.
import Papa from 'papaparse';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import type { Corpus, CorpusMeta, DocRow } from '../shared/types.js';

const DIR = path.resolve('data/corpora');
mkdirSync(DIR, { recursive: true });
const mem = new Map<string, Corpus>();

export function parseCorpus(csv: string, name: string): Corpus {
  const parsed = Papa.parse<Record<string, string>>(csv.trim(), { header: true, skipEmptyLines: true });
  if (!parsed.data.length) throw new Error('CSV has no rows');
  const columns = (parsed.meta.fields ?? []).filter((c) => c && c !== '__id');
  const idColumn = columns.find((c) => /^(doc_?id|id|pmid|cord_uid|uid)$/i.test(c)) ?? '';
  const seen = new Set<string>();
  const rows: DocRow[] = parsed.data.map((r, i) => {
    let id = idColumn ? String(r[idColumn] ?? '').trim() : '';
    if (!id || seen.has(id)) id = `row${i + 1}`;
    seen.add(id);
    const row: DocRow = { __id: id } as DocRow;
    for (const c of columns) row[c] = String(r[c] ?? '');
    return row;
  });
  const id = createHash('sha1').update(csv).digest('hex').slice(0, 12);
  return { id, name, columns, idColumn: idColumn || '__id', size: rows.length, rows };
}

export function saveCorpus(c: Corpus) {
  mem.set(c.id, c);
  writeFileSync(path.join(DIR, c.id + '.json'), JSON.stringify(c));
}

export function getCorpus(id: string): Corpus {
  const m = mem.get(id);
  if (m) return m;
  const f = path.join(DIR, id + '.json');
  if (!existsSync(f)) throw new Error(`corpus ${id} not found — upload it again`);
  const c = JSON.parse(readFileSync(f, 'utf8')) as Corpus;
  mem.set(id, c);
  return c;
}

export function listCorpora(): CorpusMeta[] {
  return readdirSync(DIR)
    .filter((f) => f.endsWith('.json'))
    .map((f) => {
      const { rows: _r, ...meta } = getCorpus(f.replace('.json', ''));
      return meta;
    });
}

/** Text of one document from the selected fields (embedding_settings.textFields). */
export function docText(row: DocRow, fields: string[], maxChars = 1800): string {
  return fields.map((f) => row[f]).filter(Boolean).join('\n').slice(0, maxChars);
}
