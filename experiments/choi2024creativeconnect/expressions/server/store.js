import fs from 'node:fs';
import path from 'node:path';

export const DATA_DIR = process.env.DATA_DIR || path.resolve('data');
export const FILES_DIR = path.join(DATA_DIR, 'files');
const STATE_FILE = path.join(DATA_DIR, 'state.json');

fs.mkdirSync(FILES_DIR, { recursive: true });

export function emptyState() {
  return {
    references: [], // reference_image + image_patches + captions + keywords + segments + arrangement
    selectedKeywords: [], // selected_keywords (versioned)
    selectedKeywordsVersion: 0,
    moodBoard: { version: 0, items: [] }, // mood_board
    recommendedKeywords: [], // recommended_keywords
    generations: [], // process 4 / 5 / 6 outputs
  };
}

export let state = load();

function load() {
  try {
    return { ...emptyState(), ...JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) };
  } catch {
    return emptyState();
  }
}

export function save() {
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

export function reset() {
  state = emptyState();
  for (const f of fs.readdirSync(FILES_DIR)) fs.rmSync(path.join(FILES_DIR, f), { force: true });
  save();
  return state;
}

export const id = (p) => `${p}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
export const filePath = (name) => path.join(FILES_DIR, name);
