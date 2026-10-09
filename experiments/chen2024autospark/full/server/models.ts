// All model steps of the design. One prompt per operation, each built only from the
// representations present in the state preceding that step. Every call goes through callModel*.
import fs from "node:fs";
import path from "node:path";
import { callModel, callModelJson } from "./llm.ts";
import { KANSEI_AXES, ALL_VISUAL_AXES } from "../shared/axes.ts";
import type { Feature, FeedbackRecord } from "../shared/types.ts";
import { DATA_DIR, newId, svgToPng } from "./store.ts";

const isStr = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;
const clean = (s: string) => s.trim().toLowerCase().replace(/[^a-z\- ]/g, "").replace(/\s+/g, " ");

// ---------------------------------------------------------------- model_1 (language model)

/** P1 [model_1 extract]: automotive_feedback_1 → kansei_words_1 (per record) */
export async function model1ExtractKansei(records: FeedbackRecord[]): Promise<Record<string, string[]>> {
  const system =
    "You are model_1, a language model that extracts Kansei (emotion/impression) words from automotive reviews. " +
    "Kansei words describe how a car's APPEARANCE feels to people (e.g. aggressive, elegant, cute, futuristic). " +
    "Exclude words about price, performance figures, comfort of the interior, or objective facts (e.g. red, long). Reply with JSON only.";
  const prompt =
    `Extract the Kansei words from each review below. Use the adjective base form, lowercase, one or two words.\n` +
    `Return JSON: {"items":[{"id":"<review id>","words":["..."]}]}\n\n` +
    records.map((r) => `[${r.id}] (${r.source}) ${r.text}`).join("\n");
  return callModelJson({ role: "model_1", system, prompt }, (v) => {
    const items = (v as { items?: unknown }).items;
    if (!Array.isArray(items)) throw new Error("items missing");
    const out: Record<string, string[]> = {};
    for (const it of items as { id?: unknown; words?: unknown }[]) {
      if (!isStr(it.id) || !Array.isArray(it.words)) continue;
      out[it.id] = (it.words as unknown[]).filter(isStr).map(clean).filter((w) => w && w.split(" ").length <= 2);
    }
    if (!Object.keys(out).length) throw new Error("no words extracted");
    return out;
  });
}

/** P1 [model_1 modify]~: kansei_words_2 → kansei_words_3 (merge synonyms, normalise) */
export async function model1ConsolidateWords(words: string[]): Promise<{ canonical: string; members: string[] }[]> {
  const system =
    "You are model_1, a language model that consolidates a list of Kansei (emotion) words for car appearance design. " +
    "Be conservative: merge only spelling variants and true synonyms that a car designer would treat as the same impression (e.g. 'sporty' and 'sport-like', 'tough' and 'rugged'). " +
    "Keep distinct nuances separate (e.g. 'cute' vs 'playful', 'futuristic' vs 'modern', 'elegant' vs 'luxurious', 'bold' vs 'dramatic'). Most groups should have one or two members. " +
    "Choose a canonical adjective per group, and drop entries that are not emotional impressions of appearance. Reply with JSON only.";
  const prompt =
    `Words:\n${words.join(", ")}\n\n` +
    `Return JSON: {"groups":[{"canonical":"<adjective>","members":["<input words>"]}],"dropped":["<input words that are not Kansei words>"]}\n` +
    `Every input word must appear in exactly one group's members or in dropped.`;
  const set = new Set(words);
  return callModelJson({ role: "model_1", system, prompt }, (v) => {
    const g = (v as { groups?: unknown }).groups;
    if (!Array.isArray(g)) throw new Error("groups missing");
    const used = new Set<string>();
    const groups: { canonical: string; members: string[] }[] = [];
    for (const it of g as { canonical?: unknown; members?: unknown }[]) {
      if (!isStr(it.canonical) || !Array.isArray(it.members)) continue;
      const members = (it.members as unknown[]).filter(isStr).map(clean).filter((m) => set.has(m) && !used.has(m));
      if (!members.length) continue;
      members.forEach((m) => used.add(m));
      groups.push({ canonical: clean(it.canonical), members });
    }
    const dropped = new Set(((v as { dropped?: unknown }).dropped as unknown[] | undefined)?.filter(isStr).map(clean) ?? []);
    // anything the model forgot is kept as its own group (never silently lost)
    for (const w of words) if (!used.has(w) && !dropped.has(w)) groups.push({ canonical: w, members: [w] });
    return groups;
  });
}

// ---------------------------------------------------------------- model_2 (text embedding)

/** [model_2 translate]: text → vector over KANSEI_AXES (batched) */
export async function model2Embed(texts: string[]): Promise<Record<string, number[]>> {
  const system =
    "You are model_2, a text embedding model for car-appearance emotion words. You map each input onto fixed semantic axes. " +
    "Rate each text on every axis from 0 (not at all) to 1 (strongly), as a perceptual association. Reply with JSON only.";
  const out: Record<string, number[]> = {};
  for (let i = 0; i < texts.length; i += 40) {
    const batch = texts.slice(i, i + 40);
    const prompt =
      `Axes (in order): ${KANSEI_AXES.join(", ")}\n\nTexts:\n${batch.map((t) => `- ${t}`).join("\n")}\n\n` +
      `Return JSON: {"vectors":{"<text>":[${KANSEI_AXES.length} numbers]}}`;
    const res = await callModelJson({ role: "model_2", system, prompt }, (v) => {
      const vecs = (v as { vectors?: Record<string, unknown> }).vectors;
      if (!vecs) throw new Error("vectors missing");
      const r: Record<string, number[]> = {};
      for (const t of batch) {
        const vec = vecs[t];
        if (!Array.isArray(vec) || vec.length !== KANSEI_AXES.length) throw new Error(`bad vector for ${t}`);
        r[t] = vec.map((x) => Math.max(0, Math.min(1, Number(x) || 0)));
      }
      return r;
    });
    Object.assign(out, res);
  }
  return out;
}

// ---------------------------------------------------------------- model_3 (large language model)

export interface Suggestion {
  word: string;
  rationale: string;
}

/** P2 [model_3 expand]~: focus_word + related_words → suggested_words (exactly five) */
export async function model3Expand(focusWord: string, related: { word: string; score: number }[], avoid: string[]): Promise<Suggestion[]> {
  const system =
    "You are model_3, a large language model assisting an automotive exterior designer with Kansei engineering. " +
    "You diverge an emotion word into distinct design directions. Reply with JSON only.";
  const prompt =
    `Focus Kansei word: "${focusWord}"\n` +
    `Related words from the semantic network (closest first): ${related.map((r) => r.word).join(", ") || "(none)"}\n` +
    `Words already on the designer's map (do not repeat): ${avoid.join(", ") || "(none)"}\n\n` +
    `Propose exactly five Kansei words (single adjectives or two-word phrases) that expand "${focusWord}" into different appearance-design directions. ` +
    `Prefer words from the related list when they fit, but you may add new ones. For each, give a one-sentence rationale on how it would show in a car's exterior.\n` +
    `Return JSON: {"suggestions":[{"word":"...","rationale":"..."}]}`;
  const avoidSet = new Set(avoid.map(clean));
  return callModelJson({ role: "model_3", system, prompt }, (v) => {
    const s = (v as { suggestions?: unknown }).suggestions;
    if (!Array.isArray(s)) throw new Error("suggestions missing");
    const seen = new Set<string>();
    const out: Suggestion[] = [];
    for (const it of s as { word?: unknown; rationale?: unknown }[]) {
      if (!isStr(it.word)) continue;
      const w = clean(it.word);
      if (!w || seen.has(w) || avoidSet.has(w) || w.split(" ").length > 2) continue;
      seen.add(w);
      out.push({ word: w, rationale: isStr(it.rationale) ? it.rationale.trim() : "" });
    }
    if (out.length < 5) throw new Error("fewer than five valid suggestions");
    return out.slice(0, 5);
  });
}

/** P4 [model_3 compose]~: candidate_features + Kansei words on the map → suggested_prompt */
export async function model3ComposePrompt(features: Feature[], kanseiWords: string[]): Promise<string> {
  const system =
    "You are model_3, a large language model that writes text-to-image prompts for automobile exterior concept renderings. Reply with JSON only.";
  const prompt =
    `Kansei words (the emotional design direction): ${kanseiWords.join(" → ") || "(none)"}\n` +
    `Selected design features:\n${features.map((f) => `- ${f.component}: shape ${f.shape}; color ${f.color}; texture ${f.texture}`).join("\n")}\n\n` +
    `Write one image-generation prompt (40–80 words) for a side-view concept car rendering that combines these features and expresses the Kansei words. ` +
    `Use concrete, visual, comma-separated phrases.\nReturn JSON: {"prompt":"..."}`;
  return callModelJson({ role: "model_3", system, prompt }, (v) => {
    const p = (v as { prompt?: unknown }).prompt;
    if (!isStr(p)) throw new Error("prompt missing");
    return p.trim();
  });
}

// ---------------------------------------------------------------- model_4 (vision-language model)

/** P3/P5 [model_4 extract]~: an image → component features (shape, color, texture) */
export async function model4ExtractFeatures(imagePath: string, imageId: string): Promise<Feature[]> {
  const system =
    "You are model_4, a vision-language model that analyses car exterior design. You describe components of the car in an image. Reply with JSON only.";
  const prompt =
    `Look at IMAGE 1 (a car). Describe 4 to 6 distinct exterior components (e.g. headlights, grille, roofline, side profile, wheels, rear lights, body color/finish). ` +
    `For each, describe its shape, color and texture concisely (a short phrase each) so a designer can reuse it in a new design. ` +
    `Describe the car's design as if it were a real vehicle: ignore the rendering or illustration style (do not mention vectors, outlines, fills, or drawing).\n` +
    `Return JSON: {"features":[{"component":"...","shape":"...","color":"...","texture":"..."}]}`;
  return callModelJson({ role: "model_4", system, prompt, imagePaths: [imagePath] }, (v) => {
    const f = (v as { features?: unknown }).features;
    if (!Array.isArray(f) || !f.length) throw new Error("features missing");
    const out = (f as Record<string, unknown>[])
      .filter((x) => isStr(x.component))
      .map((x) => ({
        id: newId("feat"),
        component: String(x.component).trim(),
        shape: isStr(x.shape) ? x.shape.trim() : "",
        color: isStr(x.color) ? x.color.trim() : "",
        texture: isStr(x.texture) ? x.texture.trim() : "",
        sourceImageId: imageId,
      }));
    if (!out.length) throw new Error("no valid features");
    return out.slice(0, 6);
  });
}

// ---------------------------------------------------------------- model_5 (text-to-image)

/** Strip anything executable from a generated SVG. */
export function sanitizeSvg(svg: string): string {
  return svg
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/\son\w+="[^"]*"/gi, "")
    .replace(/\son\w+='[^']*'/gi, "")
    .replace(/(href|xlink:href)="(?!#|data:image)[^"]*"/gi, "");
}

/** P4/P7 [model_5 generate]~: prompt → one generated image (SVG rendering). */
export async function model5Generate(prompt: string, variant: number): Promise<string> {
  const system =
    "You are model_5, a text-to-image model. You render automobile exterior concept images as a single standalone SVG document. " +
    "Output ONLY the SVG markup, no prose, no code fences.";
  const variants = ["a faithful interpretation", "a bolder, more exaggerated interpretation", "a more refined, restrained interpretation", "an unexpected, experimental interpretation"];
  const user =
    `Render ${variants[variant % variants.length]} of this prompt as a side-view (or slight three-quarter) car concept illustration:\n\n"${prompt}"\n\n` +
    `Requirements: <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 288">, a plain light background, the whole car visible and centered, ` +
    `use gradients, layered paths, wheels, lights, windows and body details to make it look like a designed car. No text, no external images, no scripts. Under 12 KB.`;
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const reply = await callModel({ role: "model_5", system, prompt: user, timeoutMs: 300_000 });
      const m = reply.match(/<svg[\s\S]*<\/svg>/i);
      if (!m) throw new Error("no <svg> in output");
      const svg = sanitizeSvg(m[0]);
      svgToPng(svg, 128); // validation: must render
      return svg;
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

// ---------------------------------------------------------------- model_6 (vision-language embedding)

const EMB_FILE = path.join(DATA_DIR, "embeddings.json");
const embCache: Record<string, number[]> = fs.existsSync(EMB_FILE) ? JSON.parse(fs.readFileSync(EMB_FILE, "utf8")) : {};
const saveEmb = () => fs.writeFileSync(EMB_FILE, JSON.stringify(embCache));

const M6_SYSTEM =
  "You are model_6, a vision-language embedding model. You place images and texts into one shared space defined by fixed visual-concept axes. " +
  "For each input, rate every axis from 0 to 1 by how strongly the input shows (image) or evokes (text) that concept. Be consistent across inputs: the same visual content must get the same ratings. Reply with JSON only.";

/**
 * [model_6 translate]: images (and optional texts) → vectors over ALL_VISUAL_AXES.
 * `images` are {key, path}; keys with cache=true are memoised (dataset/generated images).
 */
export async function model6Embed(
  images: { key: string; path: string; cache?: boolean }[],
  texts: string[] = [],
  extraAxes: string[] = [], // open-vocabulary concepts appended to the fixed axes (e.g. a prompt keyword)
): Promise<{ images: Record<string, number[]>; texts: Record<string, number[]> }> {
  const result = { images: {} as Record<string, number[]>, texts: {} as Record<string, number[]> };
  const todo = images.filter((i) => {
    if (i.cache && !extraAxes.length && embCache[i.key]) {
      result.images[i.key] = embCache[i.key];
      return false;
    }
    return true;
  });
  const axes = [...ALL_VISUAL_AXES, ...extraAxes.map((a) => `"${a}"`)];
  const n = axes.length;
  const norm = (vec: unknown) => {
    if (!Array.isArray(vec) || vec.length !== n) throw new Error("bad vector length");
    return vec.map((x) => Math.max(0, Math.min(1, Number(x) || 0)));
  };
  const BATCH = 10;
  const batches: { key: string; path: string; cache?: boolean }[][] = [];
  for (let i = 0; i < todo.length; i += BATCH) batches.push(todo.slice(i, i + BATCH));
  if (!batches.length && texts.length) batches.push([]);
  await Promise.all(
    batches.map(async (batch, bi) => {
      const withTexts = bi === 0 ? texts : [];
      const prompt =
        `Axes (in order, ${n}): ${axes.join(", ")}\n\n` +
        (batch.length ? `Embed each of the ${batch.length} images (IMAGE 1..${batch.length}).\n` : "") +
        (withTexts.length ? `Embed these texts: ${withTexts.map((t) => JSON.stringify(t)).join(", ")}\n` : "") +
        `Return JSON: {"images":[[${n} numbers] per image, in order],"texts":{"<text>":[${n} numbers]}}`;
      const res = await callModelJson(
        { role: "model_6", system: M6_SYSTEM, prompt, imagePaths: batch.map((b) => b.path), timeoutMs: 300_000 },
        (v) => {
          const o = v as { images?: unknown[]; texts?: Record<string, unknown> };
          const imgs = (o.images ?? []).map(norm);
          if (imgs.length !== batch.length) throw new Error("wrong number of image vectors");
          const txt: Record<string, number[]> = {};
          for (const t of withTexts) txt[t] = norm(o.texts?.[t]);
          return { imgs, txt };
        },
      );
      batch.forEach((b, i) => {
        result.images[b.key] = res.imgs[i];
        if (b.cache && !extraAxes.length) embCache[b.key] = res.imgs[i];
      });
      Object.assign(result.texts, res.txt);
    }),
  );
  saveEmb();
  return result;
}
