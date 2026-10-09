// JSON-file persistence for training_videos, assessments and uploaded media.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { Assessment, Keyframe, TrainingVideo, VideoAsset } from '../shared/types';

export const DATA_DIR = path.resolve(process.env.DATA_DIR ?? 'data');
export const VIDEO_DIR = path.join(DATA_DIR, 'videos');
export const FRAME_DIR = path.join(DATA_DIR, 'frames');
const DB_FILE = path.join(DATA_DIR, 'db.json');

interface Db {
  trainingVideos: TrainingVideo[];
  assessments: Assessment[];
}

fs.mkdirSync(VIDEO_DIR, { recursive: true });
fs.mkdirSync(FRAME_DIR, { recursive: true });

let db: Db = fs.existsSync(DB_FILE)
  ? JSON.parse(fs.readFileSync(DB_FILE, 'utf8'))
  : { trainingVideos: [], assessments: [] };

export function save() {
  fs.writeFileSync(DB_FILE + '.tmp', JSON.stringify(db, null, 2));
  fs.renameSync(DB_FILE + '.tmp', DB_FILE);
}

export const getDb = () => db;
export const newId = () => crypto.randomBytes(6).toString('hex');

export function frameDir(videoId: string) {
  return path.join(FRAME_DIR, videoId);
}
export function framePaths(v: VideoAsset) {
  return v.keyframes.map((k) => path.join(frameDir(v.id), k.file));
}

export interface UploadMeta {
  originalName: string;
  duration: number;
  width: number;
  height: number;
  frames: { time: number; dataUrl: string }[];
}

/** Stores a video file plus the keyframes the browser extracted from it. */
export function storeVideo(id: string, ext: string, video: Buffer, meta: UploadMeta): VideoAsset {
  const fileName = `${id}.${ext.replace(/[^a-z0-9]/gi, '') || 'mp4'}`;
  fs.writeFileSync(path.join(VIDEO_DIR, fileName), video);
  const dir = frameDir(id);
  fs.mkdirSync(dir, { recursive: true });
  const keyframes: Keyframe[] = meta.frames.map((f, index) => {
    const m = /^data:image\/(jpeg|png);base64,(.+)$/.exec(f.dataUrl);
    if (!m) throw new Error('frames must be JPEG/PNG data URLs');
    const file = `frame_${index}.${m[1] === 'png' ? 'png' : 'jpg'}`;
    fs.writeFileSync(path.join(dir, file), Buffer.from(m[2], 'base64'));
    return { index, time: f.time, file };
  });
  if (keyframes.length < 2) throw new Error('need at least 2 keyframes');
  return {
    id, fileName, originalName: meta.originalName, duration: meta.duration, width: meta.width, height: meta.height,
    keyframes, createdAt: new Date().toISOString(),
  };
}

export function removeVideoFiles(v: VideoAsset) {
  fs.rmSync(path.join(VIDEO_DIR, v.fileName), { force: true });
  fs.rmSync(frameDir(v.id), { recursive: true, force: true });
}
