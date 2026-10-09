// Single-document JSON-file persistence.
import fs from 'node:fs';
import path from 'node:path';

const FILE = process.env.STORE_FILE || path.resolve('data/store.json');

export function emptyDoc() {
  return {
    draft: '',
    origins: [], // run-length provenance [[length, 'h' | outputId], …]
    prompts: [], // prompt_*: {id, text, createdAt}
    outputs: [], // ai_output_*: {id, promptId, text, createdAt}
    published: null, // {draft, history, at}  (draft_2 + editor_history_1)
    schemas: {}, // role -> process_schema
    annotations: [], // rationales added in process 5
  };
}

export function load() {
  try {
    return { ...emptyDoc(), ...JSON.parse(fs.readFileSync(FILE, 'utf8')) };
  } catch {
    return emptyDoc();
  }
}

export function save(doc) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(doc, null, 2));
}
