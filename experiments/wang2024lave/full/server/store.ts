/** Persistent application state (single project, stored in ./data). */
import fs from 'node:fs';
import path from 'node:path';

export const DATA_DIR = path.resolve(process.env.DATA_DIR ?? 'data');
export const FOOTAGE_DIR = path.join(DATA_DIR, 'footage');
export const FRAMES_DIR = path.join(DATA_DIR, 'frames');
export const OUTPUT_DIR = path.join(DATA_DIR, 'output');
for (const d of [DATA_DIR, FOOTAGE_DIR, FRAMES_DIR, OUTPUT_DIR]) fs.mkdirSync(d, { recursive: true });

export type VideoStatus = 'queued' | 'sampling' | 'captioning' | 'narrating' | 'indexing' | 'ready' | 'error';

/** One item of footage_1 with everything process 1 derives from it. */
export interface Video {
  /** video_ids_1 */
  id: number;
  originalName: string;
  /** footage_1 file name inside FOOTAGE_DIR */
  file: string;
  duration: number;
  /** sampled_frames_1: number of 1-fps frames in FRAMES_DIR/<id>/ */
  frameCount: number;
  /** frame_captions_1, index i = second i */
  frameCaptions: string[];
  /** visual_narrations_1 */
  title: string;
  summary: string;
  status: VideoStatus;
  progress?: string;
  error?: string;
}

/** gallery: the order in which video cards are shown. */
export interface Gallery {
  order: number[];
  ranked: boolean;
  query?: string;
  scores?: Record<number, number>;
}

interface Db {
  nextId: number;
  videos: Video[];
  gallery: Gallery;
}

const DB_FILE = path.join(DATA_DIR, 'db.json');

function load(): Db {
  if (fs.existsSync(DB_FILE)) return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  return { nextId: 1, videos: [], gallery: { order: [], ranked: false } };
}

const db: Db = load();
// Anything that was mid-preprocessing when the server stopped is re-queued.
for (const v of db.videos) if (v.status !== 'ready' && v.status !== 'error') v.status = 'queued';

export function save() {
  fs.writeFileSync(DB_FILE + '.tmp', JSON.stringify(db, null, 1));
  fs.renameSync(DB_FILE + '.tmp', DB_FILE);
}

export const videos = () => db.videos;
export const getVideo = (id: number) => db.videos.find((v) => v.id === id);
export const readyVideos = () => db.videos.filter((v) => v.status === 'ready');

/** tool_1 assign: give new footage a video ID. */
export function addVideo(originalName: string, file: string): Video {
  const v: Video = {
    id: db.nextId++,
    originalName,
    file,
    duration: 0,
    frameCount: 0,
    frameCaptions: [],
    title: originalName,
    summary: '',
    status: 'queued',
  };
  db.videos.push(v);
  db.gallery.order.push(v.id);
  save();
  return v;
}

export function updateVideo(id: number, patch: Partial<Video>) {
  const v = getVideo(id);
  if (!v) return;
  Object.assign(v, patch);
  save();
}

export function deleteVideo(id: number) {
  db.videos = db.videos.filter((v) => v.id !== id);
  db.gallery.order = db.gallery.order.filter((x) => x !== id);
  save();
}

/** tool_1 compose: gallery_1 (original upload order). */
export function getGallery(): Gallery {
  const ids = new Set(db.videos.map((v) => v.id));
  const order = db.gallery.order.filter((id) => ids.has(id));
  for (const v of db.videos) if (!order.includes(v.id)) order.push(v.id);
  return { ...db.gallery, order };
}

export function setGallery(g: Gallery) {
  db.gallery = g;
  save();
}

export function resetGalleryOrder() {
  db.gallery = { order: db.videos.map((v) => v.id), ranked: false };
  save();
}
