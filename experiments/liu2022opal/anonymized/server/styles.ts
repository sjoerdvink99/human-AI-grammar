// Process 8: build the style library (r24 records + r25 vectors) from seed style names (r21).
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describeStyles, embedTexts } from './models.ts';
import type { StyleLibrary, StyleRecord } from '../shared/types.ts';

const LIB_PATH = join(dirname(fileURLToPath(import.meta.url)), '..', 'data', 'library.json');

/** r21: seed style names. */
export const STYLE_SEEDS: string[] = [
  'Art Nouveau', 'Bauhaus', 'Ukiyo-e woodblock', 'Pop Art', 'Impressionism', 'Cubism', 'Surrealism',
  'Minimalist flat vector', 'Risograph print', 'Watercolor wash', 'Charcoal sketch', 'Pixel art',
  'Low-poly 3D', 'Isometric illustration', 'Synthwave', 'Film noir', 'Mid-century modern',
  'Paper cut-out collage', 'Stained glass', 'Children\'s book gouache', 'Swiss poster design',
  'Psychedelic 1960s poster', 'Botanical engraving', 'Brutalist graphic design',
];

/** tool_1 compose: r21 → r22 (one instruction per style). */
export const composeStyleInstructions = (names: string[]) =>
  names.map(
    (n) =>
      `Describe the visual style "${n}" in one or two sentences for an illustrator: its typical colours, line quality, shapes, texture and mood.`,
  );

/** tool_1 compose: r21 + r23 → r24 records. */
export const composeStyleRecords = (names: string[], descriptions: string[]): StyleRecord[] =>
  names.map((name, i) => ({ name, description: descriptions[i] }));

let library: StyleLibrary | null = existsSync(LIB_PATH) ? JSON.parse(readFileSync(LIB_PATH, 'utf8')) : null;
let building: Promise<StyleLibrary> | null = null;
let lastError: string | null = null;

export function libraryStatus() {
  return { library, building: !!building, error: lastError };
}

export function buildLibrary(): Promise<StyleLibrary> {
  if (building) return building;
  lastError = null;
  building = (async () => {
    const names = STYLE_SEEDS; // r21
    const instructions = composeStyleInstructions(names); // r22  [tool_1 compose]
    const descriptions = await describeStyles(instructions); // r23  [model_1 generate]~
    const styles = composeStyleRecords(names, descriptions); // r24  [tool_1 compose]
    const vectors = await embedTexts(styles.map((s) => `${s.name}: ${s.description}`)); // r25  [model_2 translate]
    const lib: StyleLibrary = { styles, vectors, builtAt: new Date().toISOString() };
    mkdirSync(dirname(LIB_PATH), { recursive: true });
    writeFileSync(LIB_PATH, JSON.stringify(lib, null, 2));
    library = lib;
    return lib;
  })();
  building
    .catch((e) => (lastError = String(e?.message ?? e)))
    .finally(() => (building = null));
  return building;
}
