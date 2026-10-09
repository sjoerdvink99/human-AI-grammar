// tool_3 (part 2): prompt preparation.
//   [tool_3 extract]  requirements + captured_image -> global_prompt + local_prompts* + color_masks*
//   [tool_3 compose]  global_prompt + style -> styled_prompt, and control_weights
import { PART_COLORS, PART_COLOR_NAMES, type PartColor } from '../design/colors';
import { STYLE_PRESETS, type Style } from '../design/styles';
import { MIN_AREA_FRACTION, dilate, dilationRadius, segmentColor, type Mask } from './segment';

export interface LocalPrompt {
  color: PartColor;
  prompt: string;
}

export interface ColorMask extends Mask {
  color: PartColor;
}

export function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?;])\s+|\n+/)
    .map((s) => s.trim().replace(/[.;!?]+$/, ''))
    .filter(Boolean);
}

export function colorsIn(sentence: string): PartColor[] {
  const lower = sentence.toLowerCase();
  return PART_COLOR_NAMES.filter((c) => PART_COLORS[c].words.some((w) => new RegExp(`\\b${w}\\b`).test(lower)));
}

/** Split requirements into a global prompt (sentences naming no color) and one local prompt per named color. */
export function extractPromptText(requirements: string): { global_prompt: string; local_prompts: LocalPrompt[] } {
  const global: string[] = [];
  const local = new Map<PartColor, string[]>();
  for (const s of splitSentences(requirements)) {
    const colors = colorsIn(s);
    if (colors.length === 0) global.push(s);
    for (const c of colors) local.set(c, [...(local.get(c) ?? []), s]);
  }
  const local_prompts = [...local.entries()].map(([color, ss]) => ({ color, prompt: ss.join('. ') }));
  const global_prompt =
    global.join('. ') || (local_prompts.length ? 'An industrial product concept' : requirements.trim()) || 'An industrial product concept';
  return { global_prompt, local_prompts };
}

export interface Extracted {
  global_prompt: string;
  local_prompts: LocalPrompt[];
  color_masks: ColorMask[];
  warnings: string[];
}

export function extract(requirements: string, rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): Extracted {
  const { global_prompt, local_prompts } = extractPromptText(requirements);
  const warnings: string[] = [];
  const kept: LocalPrompt[] = [];
  const color_masks: ColorMask[] = [];
  const radius = dilationRadius(width, height);
  for (const lp of local_prompts) {
    const raw = segmentColor(rgba, width, height, lp.color);
    if (raw.area < MIN_AREA_FRACTION * width * height) {
      warnings.push(`No ${lp.color} part found in the photo; "${lp.prompt}" is used only as context.`);
      continue;
    }
    kept.push(lp);
    color_masks.push({ ...dilate(raw, radius), color: lp.color });
  }
  // Requirements for colors that are not in the photo still inform the whole design.
  const dropped = local_prompts.filter((lp) => !kept.includes(lp)).map((lp) => lp.prompt);
  return {
    global_prompt: [global_prompt, ...dropped].join('. '),
    local_prompts: kept,
    color_masks,
    warnings,
  };
}

export function composeStyledPrompt(global_prompt: string, style: Style): string {
  const suffix = STYLE_PRESETS[style].suffix;
  return suffix ? `${global_prompt}. ${suffix}` : global_prompt;
}

/** control_weights: conditioning strengths, one candidate scheme per weight. */
export const DEFAULT_CONTROL_WEIGHTS = [0.35, 0.65, 0.9];
