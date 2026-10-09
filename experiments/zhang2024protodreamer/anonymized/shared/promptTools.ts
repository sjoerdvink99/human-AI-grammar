import type { Composed, Extracted, Layout, ObjectPrompt, Region, Style } from './types.ts';

const FILLERS = /\b(um+|uh+|erm|like,|you know,?|i mean,?)\s*/gi;

function cleanTranscript(t: string): string {
  return t.replace(FILLERS, '').replace(/\s+/g, ' ').trim();
}

function sentences(t: string): string[] {
  return t
    .split(/(?<=[.!?;])\s+|\s*,\s*(?:and\s+)?|\s+and\s+/i)
    .map((s) => s.trim())
    .filter(Boolean);
}

function horizontal(cx: number, W: number): string {
  return cx < W / 3 ? 'left' : cx > (2 * W) / 3 ? 'right' : 'center';
}
function vertical(cy: number, H: number): string {
  return cy < H / 3 ? 'top' : cy > (2 * H) / 3 ? 'bottom' : 'middle';
}

/**
 * tool_3 extract: r2 + r5 + r6 -> r7 (global prompt) + r8* (per-object prompts) + r9* (regions).
 * Per-object prompts take the object label and any transcript phrase that mentions it.
 */
export function extractPrompts(layout: Layout, transcript: string, style: Style): Extracted {
  const clean = cleanTranscript(transcript);
  const phrases = sentences(clean);
  const objectPrompts: ObjectPrompt[] = [];
  const regions: Region[] = [];
  const used = new Set<string>();

  for (const o of layout.objects) {
    const keys = [o.label.toLowerCase(), o.kind.toLowerCase()];
    const hits = phrases.filter((p) => keys.some((k) => k && p.toLowerCase().includes(k)));
    hits.forEach((h) => used.add(h));
    const pos = `${vertical(o.y + o.h / 2, layout.height)} ${horizontal(o.x + o.w / 2, layout.width)}`;
    const detail = hits.length ? hits.join('; ') : o.label;
    objectPrompts.push({ objectId: o.id, text: `${o.label} (${pos}): ${detail}` });
    regions.push({ objectId: o.id, x: Math.round(o.x), y: Math.round(o.y), w: Math.round(o.w), h: Math.round(o.h) });
  }

  const rest = phrases.filter((p) => !used.has(p)).join(', ');
  const globalPrompt = [rest || clean || 'a scene', `in ${style} style`].join(', ');
  return { globalPrompt, objectPrompts, regions };
}

const STYLE_PARAMS: Record<Style, { adherence: number; detail: number }> = {
  'flat vector': { adherence: 0.9, detail: 2 },
  watercolor: { adherence: 0.7, detail: 3 },
  'pixel art': { adherence: 0.85, detail: 2 },
  'line drawing': { adherence: 0.8, detail: 3 },
  'night scene': { adherence: 0.75, detail: 4 },
  'retro poster': { adherence: 0.7, detail: 3 },
};

/** Deterministic seed from the inputs so the same composition yields the same params. */
function hashSeed(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) % 100000;
}

/**
 * tool_3 compose: r7 + r6 + r8* + r9* -> r10 (final prompt) + r11 (numeric params).
 */
export function composePrompt(layout: Layout, extracted: Extracted, style: Style, variantCount = 3): Composed {
  const p = STYLE_PARAMS[style];
  const objLines = extracted.objectPrompts.map((op, i) => {
    const r = extracted.regions[i];
    return `- ${op.text} [box x=${r.x} y=${r.y} w=${r.w} h=${r.h}]`;
  });
  const finalPrompt = [
    `Scene: ${extracted.globalPrompt}.`,
    objLines.length ? `Objects:\n${objLines.join('\n')}` : 'No explicit objects; compose freely.',
  ].join('\n');
  return {
    finalPrompt,
    params: {
      width: layout.width,
      height: layout.height,
      seed: hashSeed(finalPrompt),
      layoutAdherence: p.adherence,
      detail: p.detail,
      variantCount,
    },
  };
}
