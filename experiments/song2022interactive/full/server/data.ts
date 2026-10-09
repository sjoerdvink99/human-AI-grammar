// graph_database: a deterministic synthetic database of small molecule-like graphs.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { Graph } from '../shared/types';

export const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'database.json');

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

class Builder {
  nodes: { id: string; label: string }[] = [];
  edges: { source: string; target: string }[] = [];
  add(label: string, attachTo?: string): string {
    const id = String(this.nodes.length);
    this.nodes.push({ id, label });
    if (attachTo != null) this.edge(attachTo, id);
    return id;
  }
  edge(a: string, b: string) {
    this.edges.push({ source: a, target: b });
  }
  ring(labels: string[]): string[] {
    const ids = labels.map((l) => this.add(l));
    for (let i = 0; i < ids.length; i++) this.edge(ids[i], ids[(i + 1) % ids.length]);
    return ids;
  }
  chain(n: number, attachTo?: string): string[] {
    const ids: string[] = [];
    let prev = attachTo;
    for (let i = 0; i < n; i++) (prev = this.add('C', prev)), ids.push(prev);
    return ids;
  }
}

type Group = (b: Builder, at: string) => void;
const GROUPS: Record<string, Group> = {
  hydroxyl: (b, at) => void b.add('O', at),
  amine: (b, at) => void b.add('N', at),
  chloro: (b, at) => void b.add('Cl', at),
  thiol: (b, at) => void b.add('S', at),
  carboxyl: (b, at) => {
    const c = b.add('C', at);
    b.add('O', c);
    b.add('O', c);
  },
  amide: (b, at) => {
    const c = b.add('C', at);
    b.add('O', c);
    b.add('N', c);
  },
  methyl: (b, at) => void b.add('C', at),
  ethyl: (b, at) => void b.chain(2, at),
};
const GROUP_NAMES = Object.keys(GROUPS);

function generate(): Graph[] {
  const r = rng(7);
  const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  const graphs: Graph[] = [];
  const families: [string, (b: Builder) => void][] = [
    [
      'aromatic',
      (b) => {
        const ring = b.ring(Array(6).fill('C'));
        const k = 1 + Math.floor(r() * 3);
        for (const s of [0, 2, 3].slice(0, k)) GROUPS[pick(GROUP_NAMES)](b, ring[s]);
      },
    ],
    [
      'heterocyclic',
      (b) => {
        const size = r() < 0.5 ? 5 : 6;
        const het = pick(['N', 'O', 'S']);
        const ring = b.ring(Array.from({ length: size }, (_, i) => (i === 1 ? het : 'C')));
        const k = 1 + Math.floor(r() * 2);
        for (let i = 0; i < k; i++) GROUPS[pick(GROUP_NAMES)](b, ring[[0, 3][i]]);
      },
    ],
    [
      'fused',
      (b) => {
        const a = b.ring(Array(6).fill('C'));
        const extra = Array.from({ length: 4 }, () => b.add(r() < 0.2 ? 'N' : 'C'));
        b.edge(a[1], extra[0]);
        b.edge(extra[0], extra[1]);
        b.edge(extra[1], extra[2]);
        b.edge(extra[2], extra[3]);
        b.edge(extra[3], a[0]);
        GROUPS[pick(GROUP_NAMES)](b, a[3]);
        if (r() < 0.5) GROUPS[pick(GROUP_NAMES)](b, extra[1]);
      },
    ],
    [
      'aliphatic',
      (b) => {
        const chain = b.chain(3 + Math.floor(r() * 5));
        const k = 1 + Math.floor(r() * 3);
        for (let i = 0; i < k; i++) GROUPS[pick(GROUP_NAMES)](b, pick(chain));
      },
    ],
  ];
  let id = 0;
  for (let i = 0; i < 10; i++)
    for (const [category, make] of families) {
      const b = new Builder();
      make(b);
      graphs.push({ id: `G${String(id++).padStart(2, '0')}`, category, nodes: b.nodes, edges: b.edges });
    }
  return graphs;
}

export function loadDatabase(): Graph[] {
  if (!fs.existsSync(DB_FILE)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(DB_FILE, JSON.stringify(generate(), null, 1));
  }
  return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
}

export function hashDatabase(db: Graph[]): string {
  return crypto.createHash('sha1').update(JSON.stringify(db)).digest('hex').slice(0, 12);
}
