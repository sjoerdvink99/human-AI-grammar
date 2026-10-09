// JSON-file persistence: one file per document in data/.
import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { DocumentRecord } from '../shared/types.js';

const DIR = process.env.DATA_DIR ?? join(process.cwd(), 'data');
mkdirSync(DIR, { recursive: true });

const file = (id: string) => join(DIR, `${id.replace(/[^a-zA-Z0-9_-]/g, '')}.json`);

export function listDocs(): DocumentRecord[] {
  return readdirSync(DIR)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(join(DIR, f), 'utf8')) as DocumentRecord)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function getDoc(id: string): DocumentRecord | null {
  return existsSync(file(id)) ? (JSON.parse(readFileSync(file(id), 'utf8')) as DocumentRecord) : null;
}

export function saveDoc(doc: DocumentRecord): void {
  doc.updatedAt = new Date().toISOString();
  writeFileSync(file(doc.id), JSON.stringify(doc, null, 1));
}

export function deleteDoc(id: string): void {
  if (existsSync(file(id))) unlinkSync(file(id));
}

export function newDoc(title: string): DocumentRecord {
  const now = new Date().toISOString();
  return {
    id: randomUUID().slice(0, 8),
    title,
    createdAt: now,
    updatedAt: now,
    editorState: null,
    plainText: '',
    interactions: [],
    snapshots: [],
    history: null,
    labelCache: {},
  };
}

export const newId = () => randomUUID().slice(0, 8);
