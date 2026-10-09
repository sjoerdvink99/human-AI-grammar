// Persistent footage library: footage_1, sampled_frames_1, frame_captions_1, visual_narrations_1, video_ids_1.
import fs from "node:fs";
import path from "node:path";
import type { Video } from "../shared/types.ts";

export const DATA_DIR = path.resolve(process.env.DATA_DIR ?? "data");
export const MEDIA_DIR = path.join(DATA_DIR, "media");
const LIB_FILE = path.join(DATA_DIR, "library.json");
fs.mkdirSync(MEDIA_DIR, { recursive: true });

interface LibraryFile {
  nextId: number;
  videos: Video[];
}

let lib: LibraryFile = fs.existsSync(LIB_FILE)
  ? JSON.parse(fs.readFileSync(LIB_FILE, "utf8"))
  : { nextId: 1, videos: [] };

// Any processing interrupted by a restart is marked as an error so it can be retried.
for (const v of lib.videos) if (v.status !== "ready" && v.status !== "uploaded") v.status = "error";

export function save() {
  fs.writeFileSync(LIB_FILE, JSON.stringify(lib, null, 2));
}

export function listVideos(): Video[] {
  return lib.videos;
}

export function getVideo(id: number): Video | undefined {
  return lib.videos.find((v) => v.videoId === id);
}

/** tool_1 assign: give each footage file a sequential numeric id. */
export function assignVideoId(): number {
  return lib.nextId++;
}

export function addVideo(v: Video) {
  lib.videos.push(v);
  save();
}

export function updateVideo(id: number, patch: Partial<Video>) {
  const v = getVideo(id);
  if (v) Object.assign(v, patch);
  save();
}

export function removeVideo(id: number) {
  lib.videos = lib.videos.filter((v) => v.videoId !== id);
  save();
}

export function framePath(url: string): string {
  return path.join(MEDIA_DIR, path.basename(url));
}
