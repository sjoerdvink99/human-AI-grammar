// Deterministic [tool …] steps from design.json. Pure functions, shared by client and server.
import type {
  GeneratedImage,
  ImagePrompt,
  MatchedSpan,
  Premise,
  PremiseElementKind,
  ShotDescription,
  Storyboard,
  VisualDetails,
} from "./types";
import { FRAMINGS } from "./types";

// ---------------------------------------------------------------- P1.5 [tool compose]
/** premise_2 -> script_prompt_1 */
export function composeScriptPrompt(premise: Premise): string {
  const framing = FRAMINGS.find((f) => f.id === premise.framing);
  const lines = [
    `Write a script for a short narrative news video titled "${premise.title}".`,
    `Logline: ${premise.logline}`,
    `Framing: ${framing?.label ?? premise.framing} — ${framing?.hint ?? ""}`,
    `Angle: ${premise.angle}`,
    `Target audience: ${premise.target_audience}`,
    `Tone: ${premise.tone}`,
    `Target length: about ${premise.duration_seconds} seconds of screen time (roughly ${Math.round(
      premise.duration_seconds * 2.5,
    )} spoken words).`,
    `Setting: ${premise.setting}`,
    `Characters:`,
    ...premise.characters.map((c) => `- ${c.name} (${c.role}): ${c.description}`),
    `Key messages the video must convey:`,
    ...premise.key_messages.map((m, i) => `${i + 1}. ${m}`),
  ];
  return lines.join("\n");
}

// ---------------------------------------------------------------- P1.7 validation of [model_2 match]
/**
 * Model output gives span texts; code enforces that each is an exact substring of the script
 * and computes offsets. Spans that cannot be located or overlap an earlier span are dropped.
 */
export function locateSpans(
  script: string,
  raw: { text: string; element_kind: PremiseElementKind; element: string }[],
): MatchedSpan[] {
  const out: MatchedSpan[] = [];
  const lower = script.toLowerCase();
  for (const r of raw) {
    const text = (r.text ?? "").trim();
    if (text.length < 3) continue;
    let from = 0;
    let found = -1;
    // find the first occurrence that does not overlap an already-accepted span
    while (true) {
      let idx = script.indexOf(text, from);
      if (idx < 0) idx = lower.indexOf(text.toLowerCase(), from);
      if (idx < 0) break;
      const end = idx + text.length;
      if (!out.some((s) => idx < s.end && end > s.start)) {
        found = idx;
        break;
      }
      from = idx + 1;
    }
    if (found < 0) continue;
    out.push({
      text: script.slice(found, found + text.length),
      element_kind: r.element_kind,
      element: r.element,
      start: found,
      end: found + text.length,
    });
  }
  return out.sort((a, b) => a.start - b.start);
}

// ---------------------------------------------------------------- P1.8 / P1.11 [tool translate]
export interface PremiseElement {
  kind: PremiseElementKind;
  element: string;
  color: string;
}

const PALETTE = ["#fde68a", "#bfdbfe", "#bbf7d0", "#fbcfe8", "#ddd6fe", "#fed7aa", "#a5f3fc", "#e9d5ff", "#fecaca", "#d9f99d"];

export function premiseElements(premise: Premise): PremiseElement[] {
  const els: Omit<PremiseElement, "color">[] = [
    ...premise.key_messages.map((m) => ({ kind: "key_message" as const, element: m })),
    ...premise.characters.map((c) => ({ kind: "character" as const, element: c.name })),
    { kind: "setting", element: premise.setting },
    { kind: "angle", element: premise.angle },
  ];
  return els.map((e, i) => ({ ...e, color: PALETTE[i % PALETTE.length] }));
}

export interface HighlightSegment {
  text: string;
  span?: MatchedSpan;
  color?: string;
}

export interface HighlightedScript {
  segments: HighlightSegment[];
  coverage: (PremiseElement & { count: number })[];
}

/** script + matched_spans (+ premise for the legend) -> highlighted_script */
export function translateHighlight(script: string, spans: MatchedSpan[], premise: Premise): HighlightedScript {
  const elements = premiseElements(premise);
  const colorOf = (s: MatchedSpan) =>
    elements.find((e) => e.kind === s.element_kind && e.element === s.element)?.color ??
    elements.find((e) => e.kind === s.element_kind)?.color ??
    "#e5e7eb";
  const segments: HighlightSegment[] = [];
  let pos = 0;
  for (const s of [...spans].sort((a, b) => a.start - b.start)) {
    if (s.start < pos || s.end > script.length || script.slice(s.start, s.end) !== s.text) continue;
    if (s.start > pos) segments.push({ text: script.slice(pos, s.start) });
    segments.push({ text: s.text, span: s, color: colorOf(s) });
    pos = s.end;
  }
  if (pos < script.length) segments.push({ text: script.slice(pos) });
  const coverage = elements.map((e) => ({
    ...e,
    count: spans.filter((s) => s.element_kind === e.kind && s.element === e.element).length,
  }));
  return { segments, coverage };
}

// ---------------------------------------------------------------- P2.2 / P2.5 [tool compose]
/** visual_details -> image_prompts* */
export function composeImagePrompts(vd: VisualDetails): ImagePrompt[] {
  const style = `Style: ${vd.style}. Colour palette: ${vd.color_palette.join(", ")}.`;
  return [
    ...vd.characters.map((c) => ({
      key: `character:${c.name}`,
      kind: "character" as const,
      name: c.name,
      prompt: `Full-body character design of ${c.name} on a plain light background. Appearance: ${c.appearance}. Clothing: ${c.clothing}. ${style}`,
    })),
    ...vd.backgrounds.map((b) => ({
      key: `background:${b.name}`,
      kind: "background" as const,
      name: b.name,
      prompt: `Background scene "${b.name}" with no people. ${b.description}. Lighting: ${b.lighting}. ${style}`,
    })),
  ];
}

// ---------------------------------------------------------------- P3.2 [tool compose]
/** shot_descriptions* + visual_details + character/background images -> shot_image_prompts* */
export function composeShotImagePrompts(
  shots: ShotDescription[],
  vd: VisualDetails,
  characterImages: GeneratedImage[],
  backgroundImages: GeneratedImage[],
): ImagePrompt[] {
  const style = `Style: ${vd.style}. Colour palette: ${vd.color_palette.join(", ")}.`;
  const norm = (s: string) => s.trim().toLowerCase();
  return shots.map((shot) => {
    const bg = vd.backgrounds.find((b) => norm(b.name) === norm(shot.background));
    const chars = shot.characters
      .map((n) => vd.characters.find((c) => norm(c.name) === norm(n)))
      .filter((c): c is VisualDetails["characters"][number] => !!c);
    const refs: { name: string; svg: string }[] = [];
    const bgImg = backgroundImages.find((i) => norm(i.name) === norm(shot.background));
    if (bgImg?.svg) refs.push({ name: `background ${bgImg.name}`, svg: bgImg.svg });
    for (const c of chars) {
      const img = characterImages.find((i) => norm(i.name) === norm(c.name));
      if (img?.svg) refs.push({ name: `character ${img.name}`, svg: img.svg });
    }
    const prompt = [
      `Storyboard frame for shot ${shot.shot_number}. Camera: ${shot.camera}.`,
      `Action: ${shot.action}`,
      bg ? `Background "${bg.name}": ${bg.description}. Lighting: ${bg.lighting}.` : `Background: ${shot.background}.`,
      ...chars.map((c) => `Character ${c.name}: ${c.appearance}; wearing ${c.clothing}.`),
      style,
      refs.length ? `Reuse the shapes and colours of the reference SVGs so characters and places stay consistent.` : "",
    ]
      .filter(Boolean)
      .join("\n");
    return { key: `shot:${shot.shot_number}`, kind: "shot" as const, name: `Shot ${shot.shot_number}`, prompt, references: refs };
  });
}

// ---------------------------------------------------------------- P3.4 [tool compose]
/** script + shot_descriptions* + shot_images* -> storyboard */
export function composeStoryboard(
  script: string,
  shots: ShotDescription[],
  shotImages: GeneratedImage[],
  meta: { title: string; logline?: string; style: string },
): Storyboard {
  return {
    ...meta,
    script,
    shots: shots.map((s) => ({ ...s, svg: shotImages.find((i) => i.key === `shot:${s.shot_number}`)?.svg })),
  };
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function storyboardToHtml(sb: Storyboard): string {
  const cards = sb.shots
    .map(
      (s) => `<figure>
  ${s.svg ? `<img alt="Shot ${s.shot_number}" src="data:image/svg+xml;utf8,${encodeURIComponent(s.svg)}">` : `<div class="ph">no image</div>`}
  <figcaption><b>Shot ${s.shot_number}</b> · ${esc(s.camera)} · ${s.duration_seconds}s<br>
  <i>${esc(s.background)}${s.characters.length ? " — " + esc(s.characters.join(", ")) : ""}</i>
  <p>${esc(s.action)}</p><p class="n">${esc(s.narration)}</p></figcaption>
</figure>`,
    )
    .join("\n");
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(sb.title)} — storyboard</title>
<style>body{font-family:system-ui,sans-serif;margin:2rem;color:#111}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:1rem}
figure{margin:0;border:1px solid #ddd;border-radius:8px;overflow:hidden}img,.ph{width:100%;aspect-ratio:16/9;object-fit:cover;background:#f3f4f6;display:block}
figcaption{padding:.6rem .8rem;font-size:.9rem}.n{background:#f9fafb;border-left:3px solid #6366f1;padding:.3rem .5rem}pre{white-space:pre-wrap;background:#f9fafb;padding:1rem}</style></head>
<body><h1>${esc(sb.title)}</h1>${sb.logline ? `<p>${esc(sb.logline)}</p>` : ""}<p><small>Style: ${esc(sb.style)}</small></p>
<div class="grid">${cards}</div><h2>Script</h2><pre>${esc(sb.script)}</pre></body></html>`;
}

// ---------------------------------------------------------------- SVG validation (model_3 output)
/** Extract a single <svg> element and strip anything executable. Returns null when invalid. */
export function sanitizeSvg(raw: string): string | null {
  const m = raw.match(/<svg[\s\S]*<\/svg>/i);
  if (!m) return null;
  let svg = m[0];
  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, "")
    .replace(/(href\s*=\s*["'])\s*(?:javascript|https?):[^"']*/gi, "$1#");
  if (!/xmlns=/.test(svg.slice(0, 300))) svg = svg.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  return svg;
}
