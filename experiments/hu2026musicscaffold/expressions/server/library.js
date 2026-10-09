// tool_4 compose: assemble a music_library entry (artifact record) from the
// current attributes, sketch, generated music and alignment report, and
// persist it. music_library* is the collection of these entries.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DATA_DIR = process.env.DATA_DIR || join(dirname(fileURLToPath(import.meta.url)), '..', 'data');
export const AUDIO_DIR = join(DATA_DIR, 'audio');
const FILE = join(DATA_DIR, 'library.json');

function ensure() {
  mkdirSync(AUDIO_DIR, { recursive: true });
  if (!existsSync(FILE)) writeFileSync(FILE, '[]');
}

export function listLibrary() {
  ensure();
  return JSON.parse(readFileSync(FILE, 'utf8'));
}

export function composeEntry({ attributes, intent, symbolic_sketch, music, alignment_report, matched_pattern_id }) {
  if (!attributes || !symbolic_sketch || !music?.msk || !music?.audio_url || !alignment_report) {
    throw new Error('compose needs attributes, symbolic_sketch, music and alignment_report');
  }
  ensure();
  const lib = listLibrary();
  const entry = {
    id: music.id,
    created: new Date().toISOString(),
    title: music.title || `${attributes.mood} ${attributes.genre}`,
    intent: intent || null,
    attributes,
    matched_pattern_id: matched_pattern_id || null,
    symbolic_sketch,
    music_msk: music.msk,
    audio_url: music.audio_url,
    alignment: { text: alignment_report.text, score: alignment_report.score, total: alignment_report.total },
  };
  lib.unshift(entry);
  writeFileSync(FILE, JSON.stringify(lib, null, 2));
  return entry;
}
