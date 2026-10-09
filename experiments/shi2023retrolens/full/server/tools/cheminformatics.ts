/**
 * `tool_2` — the cheminformatics toolkit.
 *
 * Wraps RDKit (WASM) for SMILES validation, canonicalisation and depiction, and implements
 * `[tool_2 extract]` -> `(largest_ring_1: artifact numeric)` with its own ring perception over
 * the molecule's atom/bond graph (RDKit's minimal JS build reports ring counts but not sizes).
 */
import initRDKit from '@rdkit/rdkit';
import type { LargestRing } from '../../shared/types.js';

type RDKitModule = Awaited<ReturnType<typeof initRDKit>>;

let rdkitPromise: Promise<RDKitModule> | undefined;

export function rdkit(): Promise<RDKitModule> {
  if (!rdkitPromise) rdkitPromise = initRDKit();
  return rdkitPromise;
}

export class InvalidSmilesError extends Error {
  constructor(public readonly smiles: string) {
    super(`Not a valid SMILES string: ${smiles}`);
  }
}

/** Run `fn` with a parsed molecule, always freeing the WASM handle. */
async function withMol<T>(smiles: string, fn: (mol: any) => T): Promise<T> {
  const RDKit = await rdkit();
  const trimmed = smiles.trim();
  if (!trimmed) throw new InvalidSmilesError(smiles);
  let mol: any;
  try {
    mol = RDKit.get_mol(trimmed);
  } catch {
    throw new InvalidSmilesError(smiles);
  }
  if (!mol || !mol.is_valid?.()) {
    mol?.delete?.();
    throw new InvalidSmilesError(smiles);
  }
  try {
    return fn(mol);
  } finally {
    mol.delete();
  }
}

export async function canonicalize(smiles: string): Promise<string> {
  return withMol(smiles, (mol) => mol.get_smiles());
}

export async function isValidSmiles(smiles: string): Promise<boolean> {
  try {
    await canonicalize(smiles);
    return true;
  } catch {
    return false;
  }
}

/** A 2D depiction of the molecule as an SVG string. */
export async function depict(smiles: string, width = 220, height = 150): Promise<string> {
  return withMol(smiles, (mol) => {
    mol.set_new_coords();
    return mol.get_svg(width, height);
  });
}

export interface MolGraph {
  atomCount: number;
  /** Adjacency list over heavy atoms. */
  adjacency: number[][];
  bonds: [number, number][];
}

export async function molGraph(smiles: string): Promise<MolGraph> {
  return withMol(smiles, (mol) => {
    const json = JSON.parse(mol.get_json());
    const m = json.molecules?.[0];
    const atoms: unknown[] = m?.atoms ?? [];
    const rawBonds: { atoms: [number, number] }[] = m?.bonds ?? [];
    const adjacency: number[][] = atoms.map(() => []);
    const bonds: [number, number][] = [];
    for (const b of rawBonds) {
      const [a, z] = b.atoms;
      adjacency[a].push(z);
      adjacency[z].push(a);
      bonds.push([a, z]);
    }
    return { atomCount: atoms.length, adjacency, bonds };
  });
}

/**
 * Ring sizes of the smallest set of smallest rings, found by taking, for every bond, the shortest
 * cycle through that bond (BFS with the bond removed) and keeping distinct rings.
 */
export function ringSizes(graph: MolGraph): number[] {
  const { adjacency, bonds } = graph;
  const found = new Map<string, number>();

  for (const [u, v] of bonds) {
    // shortest path from u to v without using the u-v bond
    const prev = new Array<number>(graph.atomCount).fill(-1);
    const dist = new Array<number>(graph.atomCount).fill(-1);
    dist[u] = 0;
    const queue: number[] = [u];
    for (let head = 0; head < queue.length; head += 1) {
      const a = queue[head];
      if (a === v) break;
      for (const b of adjacency[a]) {
        if ((a === u && b === v) || (a === v && b === u)) continue;
        if (dist[b] !== -1) continue;
        dist[b] = dist[a] + 1;
        prev[b] = a;
        queue.push(b);
      }
    }
    if (dist[v] === -1) continue;
    const cycle: number[] = [];
    for (let at = v; at !== -1; at = prev[at]) cycle.push(at);
    const key = [...cycle].sort((a, b) => a - b).join('-');
    if (!found.has(key)) found.set(key, cycle.length);
  }

  // Keep the |bonds| - |atoms| + components smallest distinct rings (the SSSR count).
  const components = countComponents(graph);
  const expected = bonds.length - graph.atomCount + components;
  const sizes = [...found.values()].sort((a, b) => a - b);
  return expected > 0 ? sizes.slice(0, expected) : [];
}

function countComponents(graph: MolGraph): number {
  const seen = new Array<boolean>(graph.atomCount).fill(false);
  let components = 0;
  for (let i = 0; i < graph.atomCount; i += 1) {
    if (seen[i]) continue;
    components += 1;
    const stack = [i];
    seen[i] = true;
    while (stack.length) {
      const a = stack.pop()!;
      for (const b of graph.adjacency[a]) {
        if (!seen[b]) {
          seen[b] = true;
          stack.push(b);
        }
      }
    }
  }
  return components;
}

/** `[tool_2 extract]` -> `(largest_ring_1: artifact numeric)` */
export async function largestRing(smiles: string): Promise<LargestRing> {
  const graph = await molGraph(smiles);
  const sizes = ringSizes(graph).sort((a, b) => b - a);
  return {
    size: sizes[0] ?? 0,
    ringSizes: sizes,
    atomCount: graph.atomCount,
  };
}
