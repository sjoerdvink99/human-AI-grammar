import path from "node:path";
export const ROOT = process.cwd();
export const DATA_DIR = path.join(ROOT, "data");
export const IMAGES_DIR = path.join(DATA_DIR, "images");
export const PATCHES_DIR = path.join(DATA_DIR, "patches");
export const AUG_DIR = path.join(DATA_DIR, "augmented");
export const MOSAIC_DIR = path.join(DATA_DIR, "mosaics");
export const CACHE_DIR = path.join(DATA_DIR, "cache");
export const STATE_FILE = path.join(DATA_DIR, "state.json");
