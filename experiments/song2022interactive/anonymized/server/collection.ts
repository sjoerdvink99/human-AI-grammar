// r1: the graph collection. A seeded synthetic set of small molecule-like graphs,
// replaceable by data/collection.json (same Graph[] format).
import fs from 'node:fs';
import path from 'node:path';
import type { Graph } from '../shared/types.ts';

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const SUBSTITUENTS: { name: string; atoms: string[] }[] = [
  { name: 'OH', atoms: ['O'] },
  { name: 'Cl', atoms: ['Cl'] },
  { name: 'NH2', atoms: ['N'] },
  { name: 'CH3', atoms: ['C'] },
  { name: 'SH', atoms: ['S'] },
  { name: 'COOH', atoms: ['C', 'O', 'O'] },
  { name: 'CONH2', atoms: ['C', 'O', 'N'] },
];

class Builder {
  nodes: { id: string; label: string }[] = [];
  edges: [string, string][] = [];
  add(label: string, attachTo?: string) {
    const id = `n${this.nodes.length}`;
    this.nodes.push({ id, label });
    if (attachTo) this.edges.push([attachTo, id]);
    return id;
  }
  ring(labels: string[], attachTo?: string) {
    const ids = labels.map((l) => this.add(l));
    ids.forEach((id, i) => this.edges.push([id, ids[(i + 1) % ids.length]]));
    if (attachTo) this.edges.push([attachTo, ids[0]]);
    return ids;
  }
  substituent(s: { atoms: string[] }, attachTo: string) {
    const first = this.add(s.atoms[0], attachTo);
    for (const a of s.atoms.slice(1)) this.add(a, first); // e.g. carboxyl: C with two O
    return first;
  }
}

export function generateCollection(seed = 7): Graph[] {
  const r = rng(seed);
  const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  const graphs: Graph[] = [];
  const push = (family: string, name: string, b: Builder) =>
    graphs.push({ id: `g${String(graphs.length).padStart(2, '0')}`, name, family, nodes: b.nodes, edges: b.edges });

  // aromatic six-rings with substituents
  for (let i = 0; i < 7; i++) {
    const b = new Builder();
    const ring = b.ring(['C', 'C', 'C', 'C', 'C', 'C']);
    const k = 1 + Math.floor(r() * 3);
    const subs: string[] = [];
    const used = new Set<number>();
    for (let j = 0; j < k; j++) {
      let pos = Math.floor(r() * 6);
      while (used.has(pos)) pos = (pos + 1) % 6;
      used.add(pos);
      const s = pick(SUBSTITUENTS);
      subs.push(s.name);
      b.substituent(s, ring[pos]);
    }
    push('benzene', `${subs.join('-')} benzene`, b);
  }
  // pyridine-like rings
  for (let i = 0; i < 5; i++) {
    const b = new Builder();
    const ring = b.ring(['N', 'C', 'C', 'C', 'C', 'C']);
    const s = pick(SUBSTITUENTS);
    b.substituent(s, ring[1 + Math.floor(r() * 5)]);
    if (r() > 0.5) b.substituent(pick(SUBSTITUENTS), ring[3]);
    push('pyridine', `${s.name} pyridine`, b);
  }
  // five-rings with S (thiophene-like)
  for (let i = 0; i < 4; i++) {
    const b = new Builder();
    const ring = b.ring(['S', 'C', 'C', 'C', 'C']);
    const s = pick(SUBSTITUENTS);
    b.substituent(s, ring[1 + Math.floor(r() * 4)]);
    push('thiophene', `${s.name} thiophene`, b);
  }
  // chains: alcohols, amines, acids
  for (let i = 0; i < 7; i++) {
    const b = new Builder();
    const len = 3 + Math.floor(r() * 5);
    let prev = b.add('C');
    const chain = [prev];
    for (let j = 1; j < len; j++) chain.push((prev = b.add('C', prev)));
    if (r() > 0.5) b.add('C', chain[1]); // branch
    const s = pick(SUBSTITUENTS);
    b.substituent(s, prev);
    push('chain', `C${len} chain ${s.name}`, b);
  }
  // fused bicyclics
  for (let i = 0; i < 4; i++) {
    const b = new Builder();
    const a = b.ring(['C', 'C', 'C', 'C', 'C', 'C']);
    const extra = [r() > 0.5 ? 'N' : 'C', 'C', 'C', 'C'];
    const ids = extra.map((l) => b.add(l));
    b.edges.push([a[0], ids[0]], [ids[0], ids[1]], [ids[1], ids[2]], [ids[2], ids[3]], [ids[3], a[1]]);
    const s = pick(SUBSTITUENTS);
    b.substituent(s, a[3]);
    push('bicyclic', `${extra[0] === 'N' ? 'aza-' : ''}naphthalene ${s.name}`, b);
  }
  return graphs;
}

export function loadCollection(): Graph[] {
  const file = path.resolve('data/collection.json');
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8')) as Graph[];
  return generateCollection();
}
