// tool_1 = prompt construction and gallery management tool.
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { GalleryItem, GenerateRequest, GenerationSource, ImagePrompt } from "../shared/types.ts";
import { DEFAULT_GENERATION_STYLES } from "./styles.ts";
import { generateImage } from "./model3.ts";

export const DATA_DIR = join(import.meta.dirname, "..", "data");
export const IMAGE_DIR = join(DATA_DIR, "images");
const GALLERY_FILE = join(DATA_DIR, "gallery.json");

// ---------- prompt construction (compose steps of processes 4–7, 11–14) ----------

/** subject × style → text-to-image prompt. */
export function composePrompt(subject: string, style: string): string {
  return `${subject}, ${style}`;
}

/** Combine every subject with every style. */
export function composeSubjectStylePrompts(
  subjects: string[],
  styles: string[],
  source: GenerationSource,
): ImagePrompt[] {
  return subjects.flatMap((subject) =>
    styles.map((style) => ({ subject, style, text: composePrompt(subject, style), source })),
  );
}

/** Processes 4–7 & 14: each subject × default_generation_styles_1*. */
export function composeDefaultPrompts(subjects: string[], source: GenerationSource): ImagePrompt[] {
  return composeSubjectStylePrompts(subjects, DEFAULT_GENERATION_STYLES, source);
}

const SUBJECT_SOURCES: GenerationSource[] = ["keyword", "tone", "keywordIcon", "toneIcon", "customSubject"];
const STYLED_SOURCES: GenerationSource[] = ["subjectStyle", "searchedStyle", "defaultStyle"];

/** Turn a generation request into the prompt collection for its process. */
export function composeRequest(req: GenerateRequest): ImagePrompt[] {
  const subjects = [...new Set(req.subjects.map((s) => s.trim()).filter(Boolean))];
  if (!subjects.length) throw new Error("no subjects given");
  if (SUBJECT_SOURCES.includes(req.source)) return composeDefaultPrompts(subjects, req.source);
  if (STYLED_SOURCES.includes(req.source)) {
    const styles = [...new Set((req.styles ?? []).map((s) => s.trim()).filter(Boolean))];
    if (subjects.length !== 1) throw new Error("choose exactly one subject");
    if (!styles.length) throw new Error("choose at least one style");
    return composeSubjectStylePrompts(subjects, styles, req.source);
  }
  // customPrompt (15) and headline (16): the text is the prompt itself.
  return subjects.map((s) => ({ subject: s, style: null, text: s, source: req.source }));
}

// ---------- gallery management (processes 18, 19) ----------

mkdirSync(IMAGE_DIR, { recursive: true });
let gallery: GalleryItem[] = existsSync(GALLERY_FILE) ? JSON.parse(readFileSync(GALLERY_FILE, "utf8")) : [];
// Jobs that were pending when the server stopped will never finish.
for (const g of gallery) if (g.status === "pending") Object.assign(g, { status: "error", error: "interrupted" });

function save() {
  writeFileSync(GALLERY_FILE, JSON.stringify(gallery, null, 2));
}

export function getGallery(): GalleryItem[] {
  return gallery;
}

// Simple FIFO job queue for model_3 calls.
const CONCURRENCY = Number(process.env.IMAGE_CONCURRENCY ?? 3);
const queue: GalleryItem[] = [];
let running = 0;

function pump() {
  while (running < CONCURRENCY && queue.length) {
    const item = queue.shift()!;
    if (!gallery.includes(item)) continue; // removed while queued
    running++;
    generateImage(item.text)
      .then((svg) => {
        writeFileSync(join(IMAGE_DIR, `${item.id}.svg`), svg);
        Object.assign(item, { status: "done", file: `/images/${item.id}.svg`, error: undefined });
      })
      .catch((e: Error) => Object.assign(item, { status: "error", error: e.message }))
      .finally(() => {
        running--;
        save();
        pump();
      });
  }
}

/** Process 18 compose: append pending records for new prompts and start generation. */
export function enqueue(prompts: ImagePrompt[]): GalleryItem[] {
  const items: GalleryItem[] = prompts.map((p) => ({
    ...p,
    id: randomUUID(),
    status: "pending",
    file: null,
    createdAt: Date.now(),
  }));
  gallery = [...items, ...gallery];
  save();
  queue.push(...items);
  pump();
  return items;
}

/** Re-run generation for a failed item (regeneration of a generative output). */
export function retry(id: string): GalleryItem | null {
  const item = gallery.find((g) => g.id === id);
  if (!item || item.status === "pending") return null;
  Object.assign(item, { status: "pending", error: undefined });
  save();
  queue.push(item);
  pump();
  return item;
}

/** Process 19 modify: gallery_1 − discarded_images_1* → gallery_2. */
export function removeImages(ids: string[]): GalleryItem[] {
  const drop = new Set(ids);
  for (const g of gallery) {
    if (drop.has(g.id) && g.file) rmSync(join(IMAGE_DIR, `${g.id}.svg`), { force: true });
  }
  gallery = gallery.filter((g) => !drop.has(g.id));
  save();
  return gallery;
}
