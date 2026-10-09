// Model steps (model_1 … model_6) and the orchestration of processes 1, 4, 5 and 6.
import { callModel } from './llm.js';
import { state, save, id, filePath } from './store.js';
import {
  tool1Decompose, tool2ExtractArrangement, tool3ExpandLayouts, tool3SelectAlternates,
  normBox, sanitizeSvg, writeSvg, cropSegment,
} from './tools.js';
import fs from 'node:fs';

const IDEA_COUNT = 3;
const CANVAS = 512;

// ---------- validators ----------
export function cleanKeyword(k) {
  const s = String(k ?? '').toLowerCase().replace(/[^a-z0-9 '\-]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s || s.length > 32 || s.split(' ').length > 3) return null;
  return s;
}
function keywordList(x, min = 1) {
  const arr = Array.isArray(x) ? x : x?.keywords;
  if (!Array.isArray(arr)) throw new Error('expected a keyword array');
  const out = [...new Set(arr.map(cleanKeyword).filter(Boolean))];
  if (out.length < min) throw new Error('too few valid keywords');
  return out;
}

// ---------- model_1 translate~ : image_patches_1* -> captions_1* ----------
export async function model1TranslateCaptions(patches) {
  return callModel({
    role: 'model_1',
    images: patches.map((p) => filePath(p.file)),
    prompt: `You are an image captioner. The ${patches.length} images above are patches cut from one reference image, in the given order.
Write one concise, concrete caption (one sentence, max 25 words) per patch describing visible objects, materials, colours, style and mood.
Return JSON: {"captions": [string, ...]} with exactly ${patches.length} captions in the same order.`,
    validate: (x) => {
      const c = (x.captions || x).map((s) => String(s).trim()).filter(Boolean);
      if (c.length !== patches.length) throw new Error(`expected ${patches.length} captions, got ${c.length}`);
      return c;
    },
  });
}

// ---------- model_2 extract : captions_1* -> keywords_1* ----------
export async function model2ExtractKeywords(captions) {
  return callModel({
    role: 'model_2',
    prompt: `Extract design keywords from these captions of one reference image.
Captions:
${captions.map((c, i) => `${i + 1}. ${c}`).join('\n')}

Return 6 to 15 distinct keywords. Each keyword is 1-3 lowercase words and names a concrete subject/object, a style, a colour/material, or a mood that a designer could reuse.
Return JSON: {"keywords": [string, ...]}`,
    validate: (x) => keywordList(x, 3).slice(0, 15),
  });
}

// ---------- model_3 extract : reference_image_1 + keywords_1* -> segments_1* ----------
export async function model3ExtractSegments(refFile, keywords) {
  return callModel({
    role: 'model_3',
    images: [filePath(refFile)],
    prompt: `Locate visible objects in the image above. Candidate object keywords: ${JSON.stringify(keywords)}.
For each keyword that names a visible, localisable object (skip styles, colours and moods), give one bounding box in normalised coordinates (0..1, origin top-left).
Return JSON: {"segments": [{"label": string (one of the keywords, verbatim), "x": number, "y": number, "w": number, "h": number}, ...]} with 1 to 6 segments.`,
    validate: (x) => {
      const segs = (x.segments || x)
        .map((s) => ({ label: cleanKeyword(s.label), ...normBox(s) }))
        .filter((s) => s.label && keywords.includes(s.label));
      if (!segs.length) throw new Error('no valid segments');
      return segs.slice(0, 6);
    },
  });
}

// ---------- model_2 expand~ : mood_board_2 + selected_keywords_1* -> recommended_keywords_1* ----------
export async function model2ExpandKeywords(selected, boardItems) {
  const layoutHint = boardItems.map((it) => `${it.keyword} @(${Math.round(it.x)},${Math.round(it.y)})`).join('; ');
  return callModel({
    role: 'model_2',
    prompt: `A designer is building a mood board. Keywords currently on the board (with canvas positions; nearby cards are related in the designer's mind): ${layoutHint}.
Suggest 8 NEW keywords that would enrich this board: related subjects, alternative styles, materials, colour palettes or moods. Do not repeat existing keywords. Each is 1-3 lowercase words.
Return JSON: {"keywords": [string, ...]}`,
    validate: (x) => {
      const have = new Set(selected.map((k) => k.text));
      const out = keywordList(x, 1).filter((k) => !have.has(k));
      if (!out.length) throw new Error('no new keywords');
      return out.slice(0, 8);
    },
  });
}

// ---------- model_4 generate~ : merge_keywords* (+ selected_arrangement) -> descriptions* + object_lists* ----------
export async function model4GenerateDescriptions(mergeKeywords, slotCount) {
  const objRule = slotCount
    ? `Each object list must have exactly ${slotCount} objects (the composition has ${slotCount} slots).`
    : 'Each object list has 2 to 5 objects.';
  return callModel({
    role: 'model_4',
    prompt: `You are a creative director merging ideas. Combine ALL of these keywords into ${IDEA_COUNT} different, original visual composition ideas: ${JSON.stringify(mergeKeywords)}.
For each idea give a 1-2 sentence scene description and the list of concrete visual objects that appear in it.
${objRule}
Return JSON: {"ideas": [{"description": string, "objects": [{"name": string (1-3 words), "detail": string (short visual detail)}]}]}`,
    validate: (x) => {
      const ideas = (x.ideas || x).map((it) => ({
        description: String(it.description || '').trim(),
        objects: (it.objects || []).map((o) => ({ name: String(o.name || '').trim().toLowerCase(), detail: String(o.detail || '').trim() })).filter((o) => o.name),
      })).filter((it) => it.description && it.objects.length);
      if (ideas.length < 1) throw new Error('no ideas');
      if (slotCount) for (const it of ideas) it.objects = it.objects.slice(0, Math.max(slotCount, 1));
      return ideas.slice(0, IDEA_COUNT);
    },
  });
}

// ---------- model_4 generate~ : descriptions_2* + object_lists_2* -> generated_layouts_1* ----------
export async function model4GenerateLayouts(ideas) {
  return callModel({
    role: 'model_4',
    prompt: `For each composition idea below, design a layout: one bounding box per object, in normalised coordinates (0..1, origin top-left), making a balanced, readable composition. Boxes may overlap where objects overlap.
${ideas.map((it, i) => `Idea ${i}: ${it.description}\nObjects: ${it.objects.map((o) => o.name).join(', ')}`).join('\n\n')}
Return JSON: {"layouts": [[{"name": string (object name verbatim), "x": number, "y": number, "w": number, "h": number}, ...], ...]} with one layout per idea, in order.`,
    validate: (x) => {
      const ls = x.layouts || x;
      if (!Array.isArray(ls) || ls.length !== ideas.length) throw new Error('layout count mismatch');
      return ls.map((l, i) => {
        const names = new Set(ideas[i].objects.map((o) => o.name));
        const boxes = l.map((b) => ({ name: String(b.name || '').toLowerCase().trim(), ...normBox(b) })).filter((b) => names.has(b.name));
        if (!boxes.length) throw new Error(`layout ${i} has no valid boxes`);
        return boxes;
      });
    },
  });
}

// ---------- model_4 match : object_lists* + layout -> placed_objects* ----------
export async function model4MatchObjects(jobs) {
  // jobs: [{objects, description, boxes}] -> placed [{name, x, y, w, h}] per job
  return callModel({
    role: 'model_4',
    prompt: `Assign objects to layout slots. For each task, put every object into the slot whose size and position suit it best (main subject -> big/central slot, background or small props -> small/peripheral slots). Each slot holds at most one object; leave slots empty if there are more slots than objects.
${jobs.map((j, i) => `Task ${i}: "${j.description}"\nObjects: ${j.objects.map((o) => o.name).join(', ')}\nSlots: ${j.boxes.map((b, s) => `#${s} (x=${b.x}, y=${b.y}, w=${b.w}, h=${b.h})`).join('; ')}`).join('\n\n')}
Return JSON: {"assignments": [[{"slot": number, "name": string}, ...], ...]} with one list per task, in order.`,
    validate: (x) => {
      const as = x.assignments || x;
      if (!Array.isArray(as) || as.length !== jobs.length) throw new Error('assignment count mismatch');
      return as.map((a, i) => {
        const names = new Set(jobs[i].objects.map((o) => o.name));
        const used = new Set();
        const placed = [];
        for (const { slot, name } of a) {
          const n = String(name || '').toLowerCase().trim();
          const b = jobs[i].boxes[slot];
          if (!b || used.has(slot) || !names.has(n)) continue;
          used.add(slot);
          placed.push({ name: n, ...b });
        }
        if (!placed.length) throw new Error(`task ${i}: nothing placed`);
        return placed;
      });
    },
  });
}

// ---------- model_5 generate~ : description + placed objects -> image (SVG) ----------
export async function model5GenerateImage(description, objects, placed) {
  const detail = Object.fromEntries(objects.map((o) => [o.name, o.detail]));
  const svg = await callModel({
    role: 'model_5',
    prompt: `You are an illustrator who paints with SVG. Create a full-colour illustration (${CANVAS}x${CANVAS}, viewBox "0 0 ${CANVAS} ${CANVAS}") of this scene:
"${description}"
Place each object inside its box (pixel coordinates):
${placed.map((p) => `- ${p.name} (${detail[p.name] || ''}): x=${Math.round(p.x * CANVAS)} y=${Math.round(p.y * CANVAS)} w=${Math.round(p.w * CANVAS)} h=${Math.round(p.h * CANVAS)}`).join('\n')}
Fill the background appropriately. Use shapes, paths and gradients only (no text, no external images, no scripts). Keep it under 12 KB.
Return JSON: {"svg": string}`,
    validate: (x) => sanitizeSvg(x.svg),
  });
  return writeSvg(svg, 'image');
}

// ---------- model_6 translate : image -> sketch (SVG line art) ----------
export async function model6TranslateSketch(imageFile) {
  const src = fs.readFileSync(filePath(imageFile), 'utf8');
  const svg = await callModel({
    role: 'model_6',
    prompt: `Convert this SVG illustration into a rough designer's thumbnail SKETCH of the same composition: white background, black/dark-grey strokes only (no fills except white), slightly loose hand-drawn lines (stroke-width 1.5-3, stroke-linecap round), a few hatching strokes for shadows. Keep every object at the same position and size. Same viewBox. No text.
Source SVG:
${src}
Return JSON: {"svg": string}`,
    validate: (x) => sanitizeSvg(x.svg),
  });
  return writeSvg(svg, 'sketch');
}

// ---------- shared: model_5 then model_6 for each idea ----------
async function renderIdeas(gen, step) {
  step(`model_5 generate + model_6 translate: rendering ${gen.ideas.length} sketches`);
  await Promise.all(gen.ideas.map(async (idea) => {
    try {
      idea.status = 'rendering';
      idea.image = await model5GenerateImage(idea.description, idea.objects, idea.placed); // images*
      save();
      idea.sketch = await model6TranslateSketch(idea.image); // sketches*
      idea.status = 'done';
    } catch (e) {
      idea.status = 'error';
      idea.error = e.message;
    }
    save();
  }));
}

async function tracked(gen, fn) {
  gen.status = 'running';
  try {
    await fn();
    gen.status = 'done';
  } catch (e) {
    gen.status = 'error';
    gen.error = e.message;
    throw e;
  } finally {
    save();
  }
  return gen;
}

// =============== Process 1 ===============
export async function process1(ref, step) {
  step('tool_1 decompose: cutting patches');
  ref.patches = await tool1Decompose(ref.file);
  save();
  step('model_1 translate: captioning patches');
  ref.captions = await model1TranslateCaptions(ref.patches);
  save();
  step('model_2 extract: extracting keywords');
  ref.keywords = await model2ExtractKeywords(ref.captions);
  save();
  step('model_3 extract: locating objects');
  ref.segments = await model3ExtractSegments(ref.file, ref.keywords);
  for (const s of ref.segments) s.crop = await cropSegment(ref.file, s);
  save();
  step('tool_2 extract: deriving arrangement');
  ref.arrangement = tool2ExtractArrangement(ref.segments);
  ref.status = 'done';
  save();
  return ref;
}

// =============== Process 4: merge with a reference arrangement ===============
export async function process4(mergeKeywords, refId, step) {
  const ref = state.references.find((r) => r.id === refId);
  if (!ref?.arrangement) throw new Error('selected arrangement not found');
  const gen = { id: id('gen'), process: 4, mergeKeywords, arrangementRefId: refId, ideas: [], createdAt: Date.now() };
  state.generations.unshift(gen);
  return tracked(gen, async () => {
  step('model_4 generate: writing descriptions and object lists');
  const ideas = await model4GenerateDescriptions(mergeKeywords, ref.arrangement.boxes.length);
  step('tool_3 expand: building layout variants');
  gen.layoutVariants = tool3ExpandLayouts(ref.arrangement);
  const original = gen.layoutVariants[0];
  step('model_4 match: placing objects into the layout');
  const placed = await model4MatchObjects(ideas.map((it) => ({ ...it, boxes: original.boxes })));
  gen.ideas = ideas.map((it, i) => ({ id: id('idea'), ...it, layoutId: original.id, placed: placed[i], status: 'pending' }));
  save();
  await renderIdeas(gen, step);
  });
}

// =============== Process 5: merge with model-generated layouts ===============
export async function process5(mergeKeywords, step) {
  const gen = { id: id('gen'), process: 5, mergeKeywords, ideas: [], createdAt: Date.now() };
  state.generations.unshift(gen);
  return tracked(gen, async () => {
  step('model_4 generate: writing descriptions and object lists');
  const ideas = await model4GenerateDescriptions(mergeKeywords, null);
  step('model_4 generate: designing layouts');
  const layouts = await model4GenerateLayouts(ideas);
  gen.ideas = ideas.map((it, i) => ({ id: id('idea'), ...it, placed: layouts[i], status: 'pending' }));
  save();
  await renderIdeas(gen, step);
  });
}

// =============== Process 6: more sketches for a chosen idea ===============
export async function process6(genId, ideaId, step) {
  const parent = state.generations.find((g) => g.id === genId);
  const chosen = parent?.ideas.find((i) => i.id === ideaId);
  if (!parent || parent.process !== 4 || !chosen) throw new Error('chosen idea must come from a reference-layout generation');
  step('tool_3 select: picking alternate layouts');
  const alternates = tool3SelectAlternates(parent.layoutVariants, chosen.layoutId);
  const gen = {
    id: id('gen'), process: 6, parentGenId: genId, parentIdeaId: ideaId,
    mergeKeywords: parent.mergeKeywords, chosenDescription: chosen.description, ideas: [], createdAt: Date.now(),
  };
  state.generations.unshift(gen);
  return tracked(gen, async () => {
  step('model_4 match: placing objects into alternate layouts');
  const placed = await model4MatchObjects(alternates.map((l) => ({ description: chosen.description, objects: chosen.objects, boxes: l.boxes })));
  gen.ideas = alternates.map((l, i) => ({
    id: id('idea'), description: chosen.description, objects: chosen.objects, layoutId: l.id, layoutName: l.name, placed: placed[i], status: 'pending',
  }));
  save();
  await renderIdeas(gen, step);
  });
}
