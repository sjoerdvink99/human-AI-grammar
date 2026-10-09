// JSON-file persistence under data/.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { emptyBlog, emptyProfile, type BlogState, type MomentRecord, type Profile } from '../shared/types.ts';

export const DATA_DIR = path.resolve(process.env.DATA_DIR || 'data');
export const PHOTO_DIR = path.join(DATA_DIR, 'photos');
export const AUDIO_DIR = path.join(DATA_DIR, 'audio');
export const TMP_DIR = path.join(DATA_DIR, 'tmp');
for (const d of [DATA_DIR, PHOTO_DIR, AUDIO_DIR, TMP_DIR]) mkdirSync(d, { recursive: true });

function read<T>(file: string, fallback: () => T): T {
  const p = path.join(DATA_DIR, file);
  if (!existsSync(p)) return fallback();
  try {
    return { ...fallback(), ...JSON.parse(readFileSync(p, 'utf8')) };
  } catch {
    return fallback();
  }
}
function write(file: string, value: unknown) {
  writeFileSync(path.join(DATA_DIR, file), JSON.stringify(value, null, 2));
}

export const store = {
  getProfile: (): Profile => read('profile.json', emptyProfile),
  saveProfile: (p: Profile) => write('profile.json', p),
  getMoments: (): MomentRecord[] => read<{ moments: MomentRecord[] }>('moments.json', () => ({ moments: [] })).moments,
  saveMoments: (m: MomentRecord[]) => write('moments.json', { moments: m }),
  getBlog: (): BlogState => read('blog.json', emptyBlog),
  saveBlog: (b: BlogState) => write('blog.json', b),
};

/** Map a /data/... URL back to a file path. */
export function dataPath(url: string): string {
  return path.join(DATA_DIR, url.replace(/^\/data\//, ''));
}

export function saveBase64(dir: string, name: string, base64: string): string {
  const file = path.join(dir, name);
  writeFileSync(file, Buffer.from(base64, 'base64'));
  return '/data/' + path.relative(DATA_DIR, file).split(path.sep).join('/');
}
