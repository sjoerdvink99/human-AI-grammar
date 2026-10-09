// tool_1 compose steps: deterministic prompt and combination building.
import type { StyleRecord } from '../../shared/types.ts';

export const MAX_BATCH = 6;

/** r40: composition presets (artifact language*). */
export const COMPOSITIONS = [
  'close-up portrait framing',
  'wide establishing shot',
  'bird\'s-eye view',
  'isometric cutaway',
  'symmetrical centered composition',
  'silhouette against the sky',
  'split-screen contrast',
  'pattern of repeated elements',
];

/** r8 default contents: prompt modifiers (instruction language*). */
export const DEFAULT_MODIFIERS = [
  'flat vector illustration',
  'watercolor painting',
  'bold editorial poster',
  'soft pastel minimalism',
  'dramatic cinematic lighting',
  'woodcut print',
];

/** Processes 4–7 and 14: each keyword × each active modifier (r9/r12/r15/r18/r45 + r8 → r10/r13/r16/r19/r46). */
export function composeWithModifiers(keywords: string[], modifiers: string[]): string[] {
  const out: string[] = [];
  for (const k of keywords) {
    if (!modifiers.length) out.push(k);
    for (const m of modifiers) out.push(`${k}, ${m}`);
  }
  return dedupe(out);
}

/**
 * Process 17: r9 + r12 + r15 + r18 → r29. Subject-side selections (r9, r15) are crossed with tone-side selections
 * (r12, r18) into "subject, tone" combinations; when one side is empty, the other side's keywords stand alone.
 */
export function composeCombos(r9: string[], r12: string[], r15: string[], r18: string[]): string[] {
  const subjects = dedupe([...r9, ...r15]);
  const tones = dedupe([...r12, ...r18]);
  if (!subjects.length) return tones;
  if (!tones.length) return subjects;
  return subjects.flatMap((s) => tones.map((t) => `${s}, ${t}`));
}

/** Processes 11, 12: a combo × chosen styles → prompts (r34 / r38). */
export function composeWithStyles(combo: string, styles: StyleRecord[]): string[] {
  return dedupe(styles.map((s) => `${combo}, in the style of ${s.name} (${s.description})`));
}

/** Process 13: a combo × chosen compositions → prompts (r43). */
export function composeWithCompositions(combo: string, compositions: string[]): string[] {
  return dedupe(compositions.map((c) => `${combo}, ${c}`));
}

function dedupe(xs: string[]): string[] {
  return [...new Set(xs.map((x) => x.trim()).filter(Boolean))];
}
