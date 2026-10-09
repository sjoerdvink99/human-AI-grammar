// Persistence of the single local workspace in data/workspace.json.
import fs from 'node:fs';
import path from 'node:path';
import type { Workspace } from '../shared/types';

const FILE = process.env.WORKSPACE_FILE ?? path.resolve('data/workspace.json');

export function emptyWorkspace(): Workspace {
  return {
    task: '',
    criteria: [],
    promptTemplates: [
      { id: 'A', name: 'Prompt A', text: 'Summarize the following text in two sentences.\n\n{{input}}' },
      { id: 'B', name: 'Prompt B', text: 'Summarize the following text in two sentences for a 10-year-old reader.\n\n{{input}}' },
    ],
    evaluationSettings: { generatorModel: 'haiku', evaluatorModel: 'sonnet', trials: 1 },
    sampledInputIds: [],
    dataset: { inputs: [], clusters: [], embeddingMethod: '', status: 'empty' },
    runs: [],
    sessions: [],
    validation: { samples: [], groundTruth: {}, status: 'idle', evaluations: [], accuracy: [] },
    experiments: [],
  };
}

let ws: Workspace = load();

function load(): Workspace {
  try {
    const data = JSON.parse(fs.readFileSync(FILE, 'utf8')) as Workspace;
    const w = { ...emptyWorkspace(), ...data };
    // Jobs that were running when the server stopped cannot resume.
    for (const job of [...w.runs, ...w.experiments]) {
      if (job.status === 'running') {
        job.status = 'error';
        job.error = 'Interrupted by server restart';
      }
    }
    if (w.validation.status === 'running') w.validation.status = 'idle';
    if (w.dataset.status === 'embedding') w.dataset.status = 'error';
    return w;
  } catch {
    return emptyWorkspace();
  }
}

export function getWorkspace(): Workspace {
  return ws;
}

export function replaceWorkspace(next: Workspace) {
  ws = next;
  save();
}

let timer: NodeJS.Timeout | null = null;
/** Debounced write; jobs call this frequently while streaming partial results. */
export function save() {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(FILE, JSON.stringify(ws, null, 1));
  }, 300);
}

export const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
