// JSON-file persistence for conversation designs and saved runs.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const DATA_DIR = process.env.DATA_DIR ?? join(dirname(fileURLToPath(import.meta.url)), '..', 'data');
mkdirSync(DATA_DIR, { recursive: true });

function readJson<T>(name: string, fallback: T): T {
  const file = join(DATA_DIR, name);
  if (!existsSync(file)) return fallback;
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as T;
  } catch {
    return fallback;
  }
}
function writeJson(name: string, value: unknown) {
  writeFileSync(join(DATA_DIR, name), JSON.stringify(value, null, 2));
}

type WithId = { id: string };

export function makeCollection<T extends WithId>(file: string) {
  return {
    list: (): T[] => readJson<T[]>(file, []),
    get: (id: string): T | undefined => readJson<T[]>(file, []).find((x) => x.id === id),
    upsert: (item: T): T => {
      const all = readJson<T[]>(file, []);
      const i = all.findIndex((x) => x.id === item.id);
      if (i >= 0) all[i] = item;
      else all.push(item);
      writeJson(file, all);
      return item;
    },
    remove: (id: string) => writeJson(file, readJson<T[]>(file, []).filter((x) => x.id !== id)),
  };
}

export const designs = makeCollection<WithId & { version?: number }>('designs.json');
export const runs = makeCollection<WithId>('runs.json');
