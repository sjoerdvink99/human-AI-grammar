// Deterministic [tool] steps over the dataset (r1).
import type { Dataset, Example, GoldExample, Row, TestConfig } from "./types";

export function toExample(ds: Dataset, row: Row): Example {
  return { id: row.id, text: row.fields[ds.textColumn] ?? "", fields: row.fields };
}

/** Up to n human-confirmed rows of r1, used as dataset context for model_1. */
export function goldExamples(ds: Dataset, excludeIds: string[] = [], n = 6): GoldExample[] {
  return ds.rows
    .filter((r) => r.gold && !excludeIds.includes(r.id))
    .slice(-n)
    .map((r) => ({ text: r.fields[ds.textColumn] ?? "", label: r.gold! }));
}

/** P5 [tool select]: (r1 + r8_3) -> r14*. The next `size` rows that have no confirmed label yet. */
export function selectBatch(ds: Dataset, size: number): Example[] {
  return ds.rows
    .filter((r) => !r.gold)
    .slice(0, size)
    .map((r) => toExample(ds, r));
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** P6 [tool execute]: (r8_3 + r17) -> r18*. Runs the test configuration as a seeded sample of r1. */
export function executeTest(ds: Dataset, cfg: TestConfig): (Example & { gold?: string })[] {
  const pool = ds.rows.filter((r) =>
    cfg.source === "gold" ? !!r.gold : cfg.source === "unlabeled" ? !r.gold : true,
  );
  const rand = mulberry32(cfg.seed);
  const shuffled = [...pool];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled.slice(0, Math.max(0, cfg.size)).map((r) => ({ ...toExample(ds, r), gold: r.gold }));
}

/** Run async jobs with bounded concurrency, reporting each result as it lands. */
export async function runPool<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, i: number) => Promise<R>,
  onResult: (i: number, r: R | Error) => void,
): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      try {
        onResult(i, await fn(items[i], i));
      } catch (e) {
        onResult(i, e instanceof Error ? e : new Error(String(e)));
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}
