// In-memory corpus index: documents, sentences, phrase counts and document frequencies.
import fs from 'node:fs';
import path from 'node:path';
import type { Document } from '../shared/types.js';
import { phrases, splitSentences, type Sentence } from './text.js';
import { seedCorpus } from './seedCorpus.js';

export interface IndexedSentence extends Sentence { docId: string; idx: number; keys: Set<string> }
export interface IndexedDoc { doc: Document; sentences: IndexedSentence[]; tf: Map<string, number>; length: number }

export class Corpus {
  docs = new Map<string, IndexedDoc>();
  df = new Map<string, number>();
  surface = new Map<string, Map<string, number>>();
  avgLen = 1;

  constructor(docs: Document[]) { for (const d of docs) this.add(d, false); this.recompute(); }

  add(doc: Document, recompute = true): void {
    const sentences: IndexedSentence[] = splitSentences(doc.text).map((s, idx) => {
      const ps = phrases(s.text, s.start);
      for (const p of ps) {
        const m = this.surface.get(p.key) ?? new Map<string, number>();
        m.set(p.surface, (m.get(p.surface) ?? 0) + 1);
        this.surface.set(p.key, m);
      }
      return { ...s, docId: doc.id, idx, keys: new Set(ps.map((p) => p.key)) };
    });
    const tf = new Map<string, number>();
    let length = 0;
    for (const s of sentences) for (const p of phrases(s.text, s.start)) {
      tf.set(p.key, (tf.get(p.key) ?? 0) + 1);
      if (p.n === 1) length++;
    }
    this.docs.set(doc.id, { doc, sentences, tf, length });
    if (recompute) this.recompute();
  }

  recompute(): void {
    this.df.clear();
    let total = 0;
    for (const d of this.docs.values()) {
      total += d.length;
      for (const k of d.tf.keys()) this.df.set(k, (this.df.get(k) ?? 0) + 1);
    }
    this.avgLen = Math.max(1, total / Math.max(1, this.docs.size));
  }

  get N(): number { return this.docs.size; }

  idf(key: string): number {
    const df = this.df.get(key) ?? 0;
    return Math.log(1 + (this.N - df + 0.5) / (df + 0.5));
  }

  /** Most frequent surface form of a phrase key, for display. */
  display(key: string): string {
    const m = this.surface.get(key);
    if (!m) return key;
    return [...m.entries()].sort((a, b) => b[1] - a[1])[0][0];
  }

  allSentences(): IndexedSentence[] { return [...this.docs.values()].flatMap((d) => d.sentences); }

  list(): Array<{ id: string; title: string }> {
    return [...this.docs.values()].map((d) => ({ id: d.doc.id, title: d.doc.title }));
  }
}

const DATA = path.resolve(process.cwd(), 'data', 'corpus.json');

export function loadCorpus(): Corpus {
  let docs = seedCorpus;
  try {
    if (fs.existsSync(DATA)) docs = JSON.parse(fs.readFileSync(DATA, 'utf8')) as Document[];
  } catch { /* fall back to seed */ }
  return new Corpus(docs);
}

export function saveCorpus(c: Corpus): void {
  fs.mkdirSync(path.dirname(DATA), { recursive: true });
  fs.writeFileSync(DATA, JSON.stringify([...c.docs.values()].map((d) => d.doc), null, 2));
}
