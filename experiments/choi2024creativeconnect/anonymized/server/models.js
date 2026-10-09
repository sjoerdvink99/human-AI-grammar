// One function per model operation in the design. Each prompt is built only from the
// representations present in the state preceding that operation.
import { callModel } from './llm.js';
import { sanitizeSvg } from './tools.js';

const clamp01 = (v) => Math.min(1, Math.max(0, Number(v) || 0));
const box01 = (b) => {
  const x = clamp01(b?.x), y = clamp01(b?.y);
  return { x, y, w: Math.max(0.02, Math.min(1 - x, clamp01(b?.w))), h: Math.max(0.02, Math.min(1 - y, clamp01(b?.h))) };
};
const cleanKeywords = (arr, max) => {
  if (!Array.isArray(arr)) throw new Error('expected an array of keywords');
  const seen = new Set(), out = [];
  for (const k of arr) {
    const s = String(typeof k === 'object' ? k.keyword ?? '' : k).trim().toLowerCase().replace(/\s+/g, ' ');
    if (!s || s.length > 40 || seen.has(s)) continue;
    seen.add(s); out.push(s);
  }
  if (!out.length) throw new Error('no keywords returned');
  return out.slice(0, max);
};

/** model_1 translate~ : crop r2 -> caption r3 */
export function model1Caption({ cropFile, cwd }) {
  return callModel({
    role: 'model_1', cwd, images: [cropFile], format: 'text',
    prompt: `This image is a crop of a larger reference image used for visual design inspiration.
Write one caption (1-2 sentences, max 40 words) describing the concrete visual content: objects, subjects, materials, colours, style.
Reply with only the caption.`,
    validate: (t) => { const s = t.trim().replace(/^"|"$/g, ''); if (!s) throw new Error('empty caption'); return s.slice(0, 400); },
  });
}

/** model_2 extract : captions r3* -> keywords r4* */
export function model2ExtractKeywords({ captions }) {
  return callModel({
    role: 'model_2',
    prompt: `Captions of crops from one reference image:
${captions.map((c, i) => `${i + 1}. ${c}`).join('\n')}

Extract the distinct, concrete visual elements mentioned (objects, subjects, motifs; also at most 2 style/colour keywords).
Each keyword is 1-3 words, lowercase, singular. Merge duplicates. Return 6 to 14 keywords as a JSON array of strings.`,
    validate: (v) => cleanKeywords(v, 14),
  });
}

/** model_3 extract : r1 + keywords r4* -> groundings r5* */
export function model3Ground({ imageFile, keywords, width, height, cwd }) {
  return callModel({
    role: 'model_3', cwd, images: [imageFile],
    prompt: `The image is ${width}x${height} pixels. For each keyword below, locate where it appears in the image.
Keywords: ${JSON.stringify(keywords)}

Return a JSON array: [{"keyword": "<keyword exactly as given>", "boxes": [{"x":0.1,"y":0.2,"w":0.3,"h":0.4}]}]
Coordinates are fractions of image width/height (0-1), x,y is the top-left corner. Use an empty boxes array for
keywords that are not localizable (e.g. styles). At most 2 boxes per keyword.`,
    validate: (v) => {
      if (!Array.isArray(v)) throw new Error('expected array');
      const allowed = new Map(keywords.map((k) => [k.toLowerCase(), k]));
      return v.filter((g) => allowed.has(String(g.keyword).toLowerCase())).map((g) => ({
        keyword: allowed.get(String(g.keyword).toLowerCase()),
        boxes: (Array.isArray(g.boxes) ? g.boxes : []).slice(0, 2).map(box01),
      }));
    },
  });
}

/** model_2 expand~ : selected keywords r7* -> suggested keywords r9* */
export function model2Expand({ selected }) {
  return callModel({
    role: 'model_2',
    prompt: `A designer is composing a new visual from these selected keywords: ${JSON.stringify(selected)}.
Suggest 8 related but different concrete visual elements (objects, motifs, materials) that could be combined with them
to create fresh ideas. Each 1-3 words, lowercase. Do not repeat the selected keywords.
Return a JSON array of strings.`,
    validate: (v) => {
      const sel = new Set(selected.map((s) => s.toLowerCase()));
      const out = cleanKeywords(v, 12).filter((k) => !sel.has(k));
      if (!out.length) throw new Error('no new keywords');
      return out;
    },
  });
}

function validateIdeas(v, keywords) {
  const arr = Array.isArray(v) ? v : v?.ideas;
  if (!Array.isArray(arr) || !arr.length) throw new Error('expected ideas array');
  const allowed = new Map(keywords.map((k) => [k.toLowerCase(), k]));
  const ideas = arr.slice(0, 4).map((it) => {
    const objects = (it.spec?.objects || it.objects || [])
      .filter((o) => allowed.has(String(o.keyword).toLowerCase()))
      .slice(0, 4)
      .map((o) => ({ keyword: allowed.get(String(o.keyword).toLowerCase()), description: String(o.description || '').slice(0, 200) }));
    return {
      title: String(it.title || 'Untitled').slice(0, 80),
      description: String(it.description || '').slice(0, 600),
      spec: { objects, style: String(it.spec?.style || it.style || '').slice(0, 120), background: String(it.spec?.background || it.background || '').slice(0, 160) },
    };
  }).filter((i) => i.description && i.spec.objects.length);
  if (!ideas.length) throw new Error('no valid ideas (objects must use the selected keywords)');
  return ideas;
}

/** model_4 generate~ : selected keywords r11* (+ region r12) -> descriptions r13* + specs r14* */
export function model4Ideas({ keywords, region, count = 3 }) {
  const regionText = region
    ? `The composition will occupy a region that is ${Math.round(region.w * 100)}% of the canvas width and ${Math.round(region.h * 100)}% of its height (aspect ${(region.w / region.h).toFixed(2)}).`
    : 'The composition fills the whole canvas.';
  return callModel({
    role: 'model_4',
    prompt: `You help a designer recombine visual elements into new composition ideas.
Keywords to recombine: ${JSON.stringify(keywords)}
${regionText}

Create ${count} distinct ideas. Each idea combines 2-4 of the keywords in a surprising but coherent way.
Return JSON: [{"title": "...", "description": "<one-paragraph visual description usable as an image prompt>",
"spec": {"objects": [{"keyword": "<one of the keywords, exactly>", "description": "<how it looks in this idea>"}],
"style": "<visual style>", "background": "<background>"}}]`,
    validate: (v) => validateIdeas(v, keywords),
  });
}

/**
 * model_4 match : idea spec r14 + candidate slot layouts -> labeled layout r16.
 * mode 'choose': pick the single best candidate (P4). mode 'each': assign objects within every candidate (P6).
 */
export function model4Match({ description, spec, candidates, mode = 'choose' }) {
  const cand = candidates.map((c) => ({ id: c.id, slots: c.slots.map((s, i) => ({ slot: i, x: +s.x.toFixed(2), y: +s.y.toFixed(2), w: +s.w.toFixed(2), h: +s.h.toFixed(2) })) }));
  const kws = spec.objects.map((o) => o.keyword);
  const ask = mode === 'choose'
    ? `Choose the ONE candidate layout that best suits this idea and assign each object to a slot.
Return JSON: {"layoutId": "<id>", "assignments": [{"keyword": "...", "slot": 0}]}`
    : `For EACH candidate layout, assign the objects to its slots as well as possible.
Return JSON: [{"layoutId": "<id>", "assignments": [{"keyword": "...", "slot": 0}]}] with one entry per candidate.`;
  return callModel({
    role: 'model_4',
    prompt: `Idea: ${description}
Objects: ${JSON.stringify(spec.objects)}
Candidate layouts (normalized boxes, x,y top-left): ${JSON.stringify(cand)}

${ask}
Give the most important object the largest slot. Each object gets at most one slot, each slot at most one object.`,
    validate: (v) => {
      const list = mode === 'choose' ? [Array.isArray(v) ? v[0] : v] : (Array.isArray(v) ? v : [v]);
      const out = [];
      for (const m of list) {
        const c = candidates.find((x) => x.id === m?.layoutId);
        if (!c) continue;
        const used = new Set(), items = [];
        for (const a of m.assignments || []) {
          const kw = kws.find((k) => k.toLowerCase() === String(a.keyword).toLowerCase());
          const slot = c.slots[a.slot | 0];
          if (!kw || !slot || used.has(a.slot | 0) || items.some((i) => i.keyword === kw)) continue;
          used.add(a.slot | 0); items.push({ keyword: kw, box: slot });
        }
        // deterministic fallback: unassigned objects go to free slots in order
        for (const kw of kws) {
          if (items.some((i) => i.keyword === kw)) continue;
          const free = c.slots.findIndex((_, i) => !used.has(i));
          if (free < 0) break;
          used.add(free); items.push({ keyword: kw, box: c.slots[free] });
        }
        out.push({ layoutId: c.id, items });
      }
      if (!out.length) throw new Error('no valid layout match');
      return mode === 'choose' ? out[0] : out;
    },
  });
}

/** model_4 generate~ : ideas r13* + r14* -> model-generated layouts r19* (P5, no region) */
export function model4Layouts({ ideas, aspect = 1 }) {
  return callModel({
    role: 'model_4',
    prompt: `For each composition idea below, design a layout on a canvas with aspect ratio width/height = ${Number(aspect).toFixed(2)}: one bounding box per object.
Ideas: ${JSON.stringify(ideas.map((i, n) => ({ index: n, description: i.description, objects: i.spec.objects.map((o) => o.keyword) })))}

Return JSON: [{"index": 0, "items": [{"keyword": "...", "box": {"x":0.1,"y":0.1,"w":0.5,"h":0.5}}]}]
Boxes are fractions of the canvas (0-1), x,y top-left. Make layouts varied and balanced.`,
    validate: (v) => {
      if (!Array.isArray(v)) throw new Error('expected array');
      return ideas.map((idea, n) => {
        const entry = v.find((e) => (e.index | 0) === n) || v[n];
        const items = (entry?.items || []).filter((it) => idea.spec.objects.some((o) => o.keyword.toLowerCase() === String(it.keyword).toLowerCase()))
          .map((it) => ({ keyword: idea.spec.objects.find((o) => o.keyword.toLowerCase() === String(it.keyword).toLowerCase()).keyword, box: box01(it.box) }));
        if (!items.length) throw new Error(`no layout for idea ${n}`);
        return { layoutId: 'model', items };
      });
    },
  });
}

/** model_5 generate~ : description + spec + labeled layout -> rendered image r17 (SVG) */
export function model5Render({ description, spec, layout, width = 512, height = 512 }) {
  const boxes = layout.items.map((it) => ({
    keyword: it.keyword,
    description: spec.objects.find((o) => o.keyword === it.keyword)?.description || '',
    x: Math.round(it.box.x * width), y: Math.round(it.box.y * height), w: Math.round(it.box.w * width), h: Math.round(it.box.h * height),
  }));
  return callModel({
    role: 'model_5', format: 'text',
    prompt: `Draw this composition as a single self-contained SVG illustration.
Description: ${description}
Style: ${spec.style || 'flat illustration'}; background: ${spec.background || 'simple'}
Canvas: width ${width}, height ${height}. Place each object inside its box (pixels, x,y top-left):
${JSON.stringify(boxes)}

Rules: <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">; use shapes, paths and gradients only;
no text labels, no <image>, no scripts, no external references; under 12 KB. Output only the SVG markup.`,
    validate: sanitizeSvg,
  });
}

/** model_6 translate : rendered image r17 -> sketch r18 (SVG -> monochrome sketch SVG) */
export function model6Sketch({ svg }) {
  return callModel({
    role: 'model_6', format: 'text',
    prompt: `Translate this SVG illustration into a hand-drawn designer's sketch of the same composition:
keep every object's position and silhouette, but use only dark grey strokes (#333, stroke-width 1.5-3, fill none or very light grey),
slightly loose lines, white background. Keep the same viewBox. No text, no scripts, no external references.
Output only the SVG markup.

${svg}`,
    validate: sanitizeSvg,
  });
}
