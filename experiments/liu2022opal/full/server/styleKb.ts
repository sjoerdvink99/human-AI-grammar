// Process 8: construct the style knowledge base (style_knowledge_base_1* + style_embeddings_1*).
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { StyleRecord } from "../shared/types.ts";
import { composeStyleDescriptionPrompts, describeStyles } from "./model1.ts";
import { embedPassages } from "./model2.ts";
import { STYLE_CATALOG } from "./styles.ts";
import { DATA_DIR } from "./tool1.ts";

export const KB_FILE = join(DATA_DIR, "style_kb.json");

export interface StyleKb {
  styles: StyleRecord[];
  embeddings: number[][];
}

export function loadStyleKb(): StyleKb | null {
  if (!existsSync(KB_FILE)) return null;
  const kb = JSON.parse(readFileSync(KB_FILE, "utf8")) as StyleKb;
  return kb.styles.length === kb.embeddings.length ? kb : null;
}

export async function buildStyleKb(log: (m: string) => void = console.log): Promise<StyleKb> {
  const catalog = STYLE_CATALOG; // style_catalog_1*
  const BATCH = 25;
  // Cache model_1 descriptions so a failed embedding run does not redo them.
  const cacheFile = join(DATA_DIR, "style_descriptions.json");
  const cached: StyleRecord[] = existsSync(cacheFile) ? JSON.parse(readFileSync(cacheFile, "utf8")) : [];
  const styles: StyleRecord[] = cached.length === catalog.length ? cached : [];
  for (let i = styles.length ? catalog.length : 0; i < catalog.length; i += BATCH) {
    const names = catalog.slice(i, i + BATCH);
    const prompts = composeStyleDescriptionPrompts(names); // tool_1 compose → style_description_prompts_1*
    log(`model_1 describing styles ${i + 1}–${i + names.length} of ${catalog.length}`);
    styles.push(...(await describeStyles(names, prompts))); // model_1 generate → style_descriptions_1*
  }
  writeFileSync(cacheFile, JSON.stringify(styles, null, 1));
  // tool_1 compose → style_knowledge_base_1* (records of name + description)
  log("model_2 encoding style descriptions");
  const embeddings = await embedPassages(styles.map((s) => `${s.name}: ${s.description}`)); // model_2 translate
  const kb = { styles, embeddings };
  writeFileSync(KB_FILE, JSON.stringify(kb, null, 1));
  log(`wrote ${KB_FILE}`);
  return kb;
}
