// @ts-check
// tool_4 compose — music library: archives music_1 with its plan (attributes, sketch) and alignment_report_1.
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DATA_DIR } from './storage.js';

const FILE = () => path.join(DATA_DIR, 'library.json');

/** @returns {Promise<any[]>} music_library */
export async function listLibrary() {
  try { return JSON.parse(await fs.readFile(FILE(), 'utf8')); } catch { return []; }
}

async function saveLibrary(items) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(FILE(), JSON.stringify(items, null, 2));
}

/**
 * Archive a song with its plan.
 * @param {{ attributes: any, sketch: any, sketchAudioUrl?: string, music: any, alignmentReport: any }} entry
 */
export async function archiveSong({ attributes, sketch, sketchAudioUrl, music, alignmentReport }) {
  if (!attributes || !music?.audioUrl || !alignmentReport) throw new Error('archive needs attributes, music and an alignment report');
  const items = await listLibrary();
  const item = {
    id: randomUUID(),
    createdAt: new Date().toISOString(),
    title: attributes.title,
    status: 'draft',
    attributes,
    plan: { sketch, sketchAudioUrl },
    music: { audioUrl: music.audioUrl, midiUrl: music.midiUrl, seconds: music.seconds, sections: music.sections },
    alignmentReport,
  };
  items.unshift(item);
  await saveLibrary(items);
  return item;
}

/** Mark a library entry as accepted by the learner (ends the process-3 loop). */
export async function acceptSong(id) {
  const items = await listLibrary();
  const item = items.find((i) => i.id === id);
  if (!item) throw new Error('song not found');
  item.status = 'accepted';
  await saveLibrary(items);
  return item;
}
