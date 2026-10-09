// Persistence for published worked examples (= peer_examples_1* in process 2).
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync } from 'node:fs';
import { dirname } from 'node:path';

export function createStore(file) {
  const load = () => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : []);
  return {
    list: () => load(),
    get: (id) => load().find((e) => e.id === id) || null,
    add(example) {
      const all = load();
      all.unshift(example);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file + '.tmp', JSON.stringify(all, null, 2));
      renameSync(file + '.tmp', file);
      return example;
    },
  };
}
