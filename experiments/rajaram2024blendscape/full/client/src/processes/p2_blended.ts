// Process 2 — Generate Blended Environment.
//  participants_1* + video_backgrounds_2* -> [human specify] -> + meeting_activity_1 + meeting_theme_1 + composition_settings_1 + video_layout_1
//  -> [tool_1 translate] -> masked_backgrounds_1*  -> [model_1 expand]~ -> prompt_details_1
//  -> [tool_1 compose] -> generation_prompt_1 -> [model_2 generate]~ -> blended_environment_1
//  -> [model_5 extract] -> foreground_objects_1* -> [tool_1 compose] -> blended_scene_1 -> [tool_1 compose] -> scene_history_1*

import { api } from '../api';
import { drawMasked, featheredRectMask, loadImage, makeCanvas, px, svgToCanvas, toPng } from '../imaging';
import { participantRect, preservedRect } from '../../../shared/geometry';
import type { CompositionSettings, ForegroundObject, PromptDetails, Rect, VideoBackground, VideoLayout } from '../../../shared/types';
import { STAGE_H, STAGE_W } from '../../../shared/types';
import { commitScene, composePrompt, extractForeground, saveToHistory, type StepFn } from './common';
import { MAGENTA } from '../imaging';
import { sceneThumbnail } from '../render';

export interface MaskedBackgrounds { canvas: HTMLCanvasElement; preserved: { participantId: string; rect: Rect; slot: Rect }[] }

/** tool_1 translate: arranges each participant's background in their layout slot, keeps the preserved part, masks the rest. */
export async function buildMaskedBackgrounds(backgrounds: Record<string, VideoBackground>, layout: VideoLayout, settings: CompositionSettings): Promise<MaskedBackgrounds> {
  const [c, ctx] = makeCanvas();
  ctx.fillStyle = MAGENTA;
  ctx.fillRect(0, 0, STAGE_W, STAGE_H);
  const preserved: MaskedBackgrounds['preserved'] = [];
  for (const [pid, placement] of Object.entries(layout)) {
    const bg = backgrounds[pid];
    const keep = preservedRect(placement, settings.preserve[pid] ?? 0.5);
    if (!bg || !keep) continue;
    const slot = participantRect(placement);
    const img = await loadImage(bg.png);
    const s = px(slot), k = px(keep);
    ctx.save();
    ctx.beginPath();
    ctx.rect(k.x, k.y, k.w, k.h);
    ctx.clip();
    ctx.drawImage(img, s.x, s.y, s.w, s.h);
    ctx.restore();
    preserved.push({ participantId: pid, rect: keep, slot });
  }
  return { canvas: c, preserved };
}

/** Blends real preserved background pixels over the generated scene with feathered seams (completes the inpainting). */
export async function blendPreserved(generated: HTMLCanvasElement, masked: MaskedBackgrounds, backgrounds: Record<string, VideoBackground>): Promise<HTMLCanvasElement> {
  const [out, ctx] = makeCanvas();
  ctx.drawImage(generated, 0, 0);
  for (const p of masked.preserved) {
    const img = await loadImage(backgrounds[p.participantId].png);
    const [layer, lctx] = makeCanvas();
    const s = px(p.slot);
    lctx.drawImage(img, s.x, s.y, s.w, s.h);
    const k = px(p.rect);
    drawMasked(ctx, layer, featheredRectMask(k, Math.min(48, k.w * 0.25)));
  }
  return out;
}

export interface BlendedResult {
  masked: MaskedBackgrounds;
  details: PromptDetails;
  generationPrompt: string;
  environment: HTMLCanvasElement;
  svg: string;
  foreground: ForegroundObject[];
  historyId: string;
}

export async function generateBlendedEnvironment(
  input: { activity: string; theme: string; settings: CompositionSettings; layout: VideoLayout; backgrounds: Record<string, VideoBackground> },
  step: StepFn,
  partial: (r: Partial<BlendedResult>) => void,
): Promise<BlendedResult> {
  step('tool_1 translate: arranging and masking backgrounds');
  const masked = await buildMaskedBackgrounds(input.backgrounds, input.layout, input.settings);
  partial({ masked });

  step('model_1 expand: suggesting objects and style');
  const details = await api.expand({ activity: input.activity, theme: input.theme });
  partial({ details });

  step('tool_1 compose: building the image prompt');
  const generationPrompt = composePrompt({ activity: input.activity, theme: input.theme }, details);
  partial({ generationPrompt });

  step('model_2 generate: inpainting the space between backgrounds');
  const svg = await api.generateEnvironment({
    maskedBackgrounds: toPng(masked.canvas),
    preserved: masked.preserved.map((p) => p.rect),
    generationPrompt,
    layout: input.layout,
  });
  const generated = await svgToCanvas(svg, STAGE_W, STAGE_H);
  const environment = await blendPreserved(generated, masked, input.backgrounds);
  partial({ environment, svg });

  step('model_5 extract: segmenting foreground objects');
  const foreground = await extractForeground(environment, svg, input.layout);
  partial({ foreground });

  step('tool_1 compose: compositing participants into the scene');
  // The live scene is composed continuously by the Stage once the scene is committed below.
  const envPng = toPng(environment);
  const thumb = await sceneThumbnail(envPng, input.layout, foreground);
  step('tool_1 compose: saving to history');
  const saved = saveToHistory({
    label: `${input.activity || 'Meeting'} · ${input.theme || 'untitled theme'}`,
    process: 'Generate Blended Environment',
    environment: envPng,
    svg,
    layout: input.layout,
    foreground,
    thumbnail: thumb,
  });
  commitScene(environment, svg, foreground, input.layout, saved.id);
  return { masked, details, generationPrompt, environment, svg, foreground, historyId: saved.id };
}
