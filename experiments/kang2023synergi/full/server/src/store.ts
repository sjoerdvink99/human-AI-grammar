/** JSON-file persistence for papers, clips, thread runs and the outline. */
import fs from 'node:fs';
import path from 'node:path';
import type { Clip, OutlineNode, Paper, ThreadRun } from './types.js';

export const DATA_DIR = process.env.DATA_DIR || path.resolve(process.cwd(), 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const FILE = path.join(DATA_DIR, 'state.json');

interface State {
  papers: Record<string, Paper>;
  clips: Clip[];
  runs: ThreadRun[];
  outline: OutlineNode;
}

const empty = (): State => ({
  papers: {},
  clips: [],
  runs: [],
  outline: { id: 'root', kind: 'root', label: 'My outline', children: [] },
});

export const state: State = fs.existsSync(FILE) ? { ...empty(), ...JSON.parse(fs.readFileSync(FILE, 'utf8')) } : empty();

// Runs interrupted by a server restart can't resume.
for (const r of state.runs) if (r.status === 'running') Object.assign(r, { status: 'error', error: 'interrupted' });

let timer: NodeJS.Timeout | null = null;
export function save() {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    fs.writeFileSync(FILE, JSON.stringify(state));
  }, 200);
}
