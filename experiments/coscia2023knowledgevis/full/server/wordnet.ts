import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

// Minimal WordNet 3.1 reader over the raw dict files shipped by the `wordnet-db` package.
const require = createRequire(import.meta.url);
const DICT: string = require('wordnet-db').path;

export type Pos = 'n' | 'v' | 'a';
const FILE: Record<Pos, string> = { n: 'noun', v: 'verb', a: 'adj' };

export interface Synset {
  key: string; // pos:offset
  pos: Pos;
  words: string[];
  hypernyms: string[]; // keys
  similarTo: string[]; // keys (adjectives)
  satellite: boolean;
}

interface IndexEntry { offsets: string[]; tagged: number }
const indexes = new Map<Pos, Map<string, IndexEntry>>();
const fds = new Map<Pos, number>();
const synsets = new Map<string, Synset>();

function index(pos: Pos): Map<string, IndexEntry> {
  let m = indexes.get(pos);
  if (m) return m;
  m = new Map();
  const text = fs.readFileSync(path.join(DICT, `index.${FILE[pos]}`), 'utf8');
  for (const line of text.split('\n')) {
    if (!line || line.startsWith(' ')) continue;
    const f = line.trim().split(' ');
    const count = Number(f[2]);
    // f[f.length - count - 1] is tagsense_cnt: how many senses were seen in sense-tagged corpora
    m.set(f[0], { offsets: f.slice(f.length - count).map((o) => `${pos}:${o}`), tagged: Number(f[f.length - count - 1]) });
  }
  indexes.set(pos, m);
  return m;
}

function readLine(pos: Pos, offset: number): string {
  let fd = fds.get(pos);
  if (fd === undefined) {
    fd = fs.openSync(path.join(DICT, `data.${FILE[pos]}`), 'r');
    fds.set(pos, fd);
  }
  let size = 4096;
  for (;;) {
    const buf = Buffer.alloc(size);
    const n = fs.readSync(fd, buf, 0, size, offset);
    const s = buf.subarray(0, n).toString('utf8');
    const nl = s.indexOf('\n');
    if (nl >= 0 || n < size) return nl >= 0 ? s.slice(0, nl) : s;
    size *= 4;
  }
}

export function synset(key: string): Synset {
  const cached = synsets.get(key);
  if (cached) return cached;
  const [pos, off] = key.split(':') as [Pos, string];
  const f = readLine(pos, Number(off)).split('|')[0].trim().split(' ');
  const ssType = f[2];
  const wCnt = parseInt(f[3], 16);
  const words: string[] = [];
  for (let i = 0; i < wCnt; i++) words.push(f[4 + i * 2].replace(/\(.*\)$/, ''));
  let i = 4 + wCnt * 2;
  const pCnt = Number(f[i++]);
  const hypernyms: string[] = [];
  const similarTo: string[] = [];
  for (let p = 0; p < pCnt; p++, i += 4) {
    const sym = f[i];
    const tpos = f[i + 2] === 's' ? 'a' : (f[i + 2] as Pos);
    const target = `${tpos}:${f[i + 1]}`;
    if (sym === '@' || sym === '@i') hypernyms.push(target);
    if (sym === '&') similarTo.push(target);
  }
  const s: Synset = { key, pos, words, hypernyms, similarTo, satellite: ssType === 's' };
  synsets.set(key, s);
  return s;
}

/** Very small morphological normaliser (subset of WordNet's morphy). */
export function lemmaCandidates(word: string): string[] {
  const w = word.toLowerCase().replace(/\s+/g, '_');
  const c = [w];
  const rules: [RegExp, string][] = [
    [/ies$/, 'y'], [/ves$/, 'f'], [/ses$/, 's'], [/xes$/, 'x'], [/ches$/, 'ch'], [/shes$/, 'sh'], [/men$/, 'man'],
    [/s$/, ''], [/ied$/, 'y'], [/ed$/, ''], [/ed$/, 'e'], [/ing$/, ''], [/ing$/, 'e'], [/er$/, ''], [/est$/, ''],
  ];
  for (const [re, rep] of rules) if (re.test(w)) c.push(w.replace(re, rep));
  return [...new Set(c)];
}

/**
 * Synsets for a word: the part of speech whose senses are most frequent in WordNet's sense-tagged
 * corpora (ties: noun > verb > adjective), then its most frequent senses first.
 */
export function lookup(word: string, maxSenses = 2): Synset[] {
  let best: IndexEntry | undefined;
  for (const pos of ['n', 'v', 'a'] as Pos[]) {
    for (const lemma of lemmaCandidates(word)) {
      const e = index(pos).get(lemma);
      if (e) {
        if (!best || e.tagged > best.tagged) best = e;
        break;
      }
    }
  }
  return best ? best.offsets.slice(0, maxSenses).map(synset) : [];
}

const ancestorCache = new Map<string, Map<string, number>>();
/** Map ancestor key -> shortest distance (including self at 0). A virtual root per POS is added. */
export function ancestors(s: Synset): Map<string, number> {
  const c = ancestorCache.get(s.key);
  if (c) return c;
  const out = new Map<string, number>();
  if (s.pos === 'a') {
    // adjectives: no hypernyms; satellite -> head cluster via similar-to
    out.set(s.key, 0);
    if (s.satellite) for (const h of s.similarTo) out.set(h, 1);
    const top = Math.max(...out.values());
    out.set('ROOT:a', top + 1);
  } else {
    const queue: [string, number][] = [[s.key, 0]];
    let maxD = 0;
    while (queue.length) {
      const [k, d] = queue.shift()!;
      if (out.has(k) && out.get(k)! <= d) continue;
      out.set(k, d);
      maxD = Math.max(maxD, d);
      for (const h of synset(k).hypernyms) queue.push([h, d + 1]);
    }
    out.set(`ROOT:${s.pos}`, maxD + 1);
  }
  ancestorCache.set(s.key, out);
  return out;
}

const depthCache = new Map<string, number>();
/** Depth from the virtual root (root = 1). */
export function depth(key: string): number {
  if (key.startsWith('ROOT:')) return 1;
  const c = depthCache.get(key);
  if (c !== undefined) return c;
  const s = synset(key);
  let d: number;
  if (s.pos === 'a') d = s.satellite ? 3 : 2;
  else d = s.hypernyms.length ? 1 + Math.min(...s.hypernyms.map(depth)) : 2;
  depthCache.set(key, d);
  return d;
}

/** Wu–Palmer similarity between two synsets via their deepest common ancestor. */
export function wupSimilarity(a: Synset, b: Synset): number {
  if (a.pos !== b.pos) return 0;
  const A = ancestors(a);
  const B = ancestors(b);
  let best = 0;
  for (const [k, da] of A) {
    const db = B.get(k);
    if (db === undefined) continue;
    const d = depth(k);
    const sim = (2 * d) / (da + db + 2 * d);
    if (sim > best) best = sim;
  }
  return best;
}

export function synsetLabel(key: string): string {
  if (key.startsWith('ROOT:')) return '';
  return synset(key).words[0].replace(/_/g, ' ');
}
