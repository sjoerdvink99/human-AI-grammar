import fs from "node:fs/promises";
import path from "node:path";

export const DATA_DIR = path.resolve(process.env.DATA_DIR ?? "data");
export const VIDEOS_DIR = path.join(DATA_DIR, "videos");
export const SESSIONS_DIR = path.join(DATA_DIR, "sessions");
export const UPLOADS_DIR = path.join(DATA_DIR, "uploads");

export async function ensureDirs() {
  for (const d of [VIDEOS_DIR, SESSIONS_DIR, UPLOADS_DIR]) await fs.mkdir(d, { recursive: true });
}

export const videoDir = (id: string) => path.join(VIDEOS_DIR, safeId(id));
export const videoUrl = (id: string) => `/media/videos/${safeId(id)}`;

export function safeId(id: string): string {
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error("bad id");
  return id;
}

export async function readJson<T>(file: string): Promise<T | undefined> {
  try {
    return JSON.parse(await fs.readFile(file, "utf8")) as T;
  } catch {
    return undefined;
  }
}

export async function writeJson(file: string, value: unknown) {
  const tmp = `${file}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(value, null, 2));
  await fs.rename(tmp, file);
}

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
