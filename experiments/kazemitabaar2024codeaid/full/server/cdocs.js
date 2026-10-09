// tool_3: Standard C Library documentation lookup against a local database.
import { readFileSync } from 'node:fs';

const c_documentation_database = JSON.parse(
  readFileSync(new URL('../data/c_docs.json', import.meta.url), 'utf8'),
);

/** Normalize model-supplied names like "printf()" or "stdio.h: printf". */
const clean = (n) => String(n).trim().replace(/\(.*$/, '').replace(/^.*[:\s]/, '').trim();

/**
 * tool_3 match: function names -> existing documentation records (no generation).
 * @param {string[]} functionNames
 * @returns {Array<{name:string, documented:boolean, doc?:object}>}
 */
export function matchFunctionDocs(functionNames) {
  const seen = new Set();
  const out = [];
  for (const raw of functionNames || []) {
    const name = clean(raw);
    if (!name || seen.has(name)) continue;
    seen.add(name);
    const doc = c_documentation_database[name];
    out.push(doc ? { name, documented: true, doc } : { name, documented: false });
  }
  return out;
}

export const documentedFunctionCount = Object.keys(c_documentation_database).length;
