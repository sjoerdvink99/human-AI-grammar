/**
 * `tool_1` — the purchasable molecule database.
 *
 * `[tool_1 match]` -> `(availability_1: label categorical)`
 *
 * The catalog is a bundled JSON list of building blocks; matching is on RDKit-canonical SMILES so
 * the same molecule written differently still matches.
 */
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { Availability } from '../../shared/types.js';
import { canonicalize } from './cheminformatics.js';

export interface CatalogEntry {
  name: string;
  smiles: string;
  supplier: string;
  tier: 'purchasable' | 'readily_available';
}

export interface AvailabilityMatch {
  availability_1: Availability;
  entry?: CatalogEntry;
}

let indexPromise: Promise<Map<string, CatalogEntry>> | undefined;

async function catalogIndex(): Promise<Map<string, CatalogEntry>> {
  if (!indexPromise) {
    indexPromise = (async () => {
      const path = fileURLToPath(new URL('../data/catalog.json', import.meta.url));
      const entries = JSON.parse(await readFile(path, 'utf8')) as CatalogEntry[];
      const index = new Map<string, CatalogEntry>();
      for (const entry of entries) {
        try {
          index.set(await canonicalize(entry.smiles), entry);
        } catch {
          // A malformed catalog line is skipped rather than failing the whole lookup.
        }
      }
      return index;
    })();
  }
  return indexPromise;
}

export async function catalogSize(): Promise<number> {
  return (await catalogIndex()).size;
}

/** `[tool_1 match]` */
export async function matchAvailability(smiles: string): Promise<AvailabilityMatch> {
  const index = await catalogIndex();
  const canonical = await canonicalize(smiles);
  const entry = index.get(canonical);
  if (!entry) return { availability_1: 'unavailable' };
  return { availability_1: entry.tier, entry };
}

export function isAvailable(availability: Availability): boolean {
  return availability !== 'unavailable';
}

/** Batch form used when validating predicted routes and scoring revisions. */
export async function matchMany(
  smilesList: string[],
): Promise<{ smiles: string; availability_1: Availability }[]> {
  const out: { smiles: string; availability_1: Availability }[] = [];
  for (const smiles of smilesList) {
    try {
      const { availability_1 } = await matchAvailability(smiles);
      out.push({ smiles, availability_1 });
    } catch {
      out.push({ smiles, availability_1: 'unavailable' });
    }
  }
  return out;
}
