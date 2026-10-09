// Processes 3–7.
import { api } from '../api';
import { imageToCanvas, makeCanvas, pastePatch, px, svgToCanvas, toJpeg, toPng } from '../imaging';
import { store } from '../store';
import { autoLayout, seatBehind } from '../../../shared/geometry';
import type { ForegroundObject, PromptDetails, Rect, RestyleSettings, SavedDesign, VideoLayout } from '../../../shared/types';
import { STAGE_H, STAGE_W } from '../../../shared/types';
import { commitScene, composePrompt, extractForeground, type StepFn } from './common';

export interface RestyleResult { details: PromptDetails; prompt: string; environment: HTMLCanvasElement; svg: string; foreground: ForegroundObject[] }

/**
 * Process 3 — Generate Environment from Image Prior.
 *  uploaded_environment_1 + participants_1* -> [human specify] -> + meeting_activity_2 + meeting_theme_2 + composition_settings_2 + video_layout_2
 *  -> [model_1 expand]~ -> prompt_details_2 -> [tool_1 compose] -> image_prompt_1
 *  -> [model_3 modify]~ -> uploaded_environment_2 -> [model_5 extract] -> prior_foreground_objects_1* -> [tool_1 compose] -> uploaded_scene_1
 */
export async function generateFromImagePrior(
  input: { uploaded: HTMLCanvasElement; activity: string; theme: string; settings: RestyleSettings; layout: VideoLayout },
  step: StepFn,
  partial: (r: Partial<RestyleResult>) => void,
): Promise<RestyleResult> {
  step('model_1 expand: enhancing the prompts');
  const details = await api.expand({ activity: input.activity, theme: input.theme, context: 'The room will be created by restyling an uploaded photo of a real space.' });
  partial({ details });
  step('tool_1 compose: building the image prompt');
  const prompt = composePrompt({ activity: input.activity, theme: input.theme }, details);
  partial({ prompt });
  step('model_3 modify: restyling the uploaded image (structure-conditioned)');
  const svg = await api.restyle({ source: toJpeg(input.uploaded, 0.9), prompt, structure: input.settings.structure, layout: input.layout });
  const environment = await svgToCanvas(svg, STAGE_W, STAGE_H);
  partial({ environment, svg });
  step('model_5 extract: segmenting foreground objects');
  const foreground = await extractForeground(environment, svg, input.layout);
  partial({ foreground });
  step('tool_1 compose: compositing participants');
  commitScene(environment, svg, foreground, input.layout);
  return { details, prompt, environment, svg, foreground };
}

/**
 * Process 4 — Restyle Existing Environment (repeatable).
 *  blended_environment_1 + participants_1* + video_layout_1 -> [human specify] -> + restyle_instruction_1 + restyle_settings_1
 *  -> [model_1 expand]~ -> prompt_details_3 -> [tool_1 compose] -> restyle_prompt_1
 *  -> [model_3 modify]~ -> blended_environment_2 -> [model_5 extract] -> foreground_objects_2* -> [tool_1 compose] -> blended_scene_2
 */
export async function restyleEnvironment(
  input: { environment: string; instruction: string; settings: RestyleSettings; layout: VideoLayout },
  step: StepFn,
  partial: (r: Partial<RestyleResult>) => void,
): Promise<RestyleResult> {
  step('model_1 expand: enhancing the restyle instruction');
  const details = await api.expand({ activity: '', theme: input.instruction, context: 'Restyling an existing meeting room; the instruction gives a new activity or theme.' });
  partial({ details });
  step('tool_1 compose: building the restyle prompt');
  const prompt = composePrompt({ instruction: input.instruction }, details);
  partial({ prompt });
  step('model_3 modify: transforming the scene, keeping its structure');
  const src = await imageToCanvas(input.environment);
  const svg = await api.restyle({ source: toJpeg(src, 0.9), prompt, structure: input.settings.structure, layout: input.layout });
  const environment = await svgToCanvas(svg, STAGE_W, STAGE_H);
  partial({ environment, svg });
  step('model_5 extract: segmenting foreground objects');
  const foreground = await extractForeground(environment, svg, input.layout);
  partial({ foreground });
  step('tool_1 compose: compositing participants');
  commitScene(environment, svg, foreground, input.layout);
  return { details, prompt, environment, svg, foreground };
}

/**
 * Process 5 — Edit Scene Region.
 *  blended_environment_2 + … -> [human select] -> edit_region_1 -> [human specify] -> edit_instruction_1
 *  -> [model_4 modify]~ -> blended_environment_3 -> [model_5 extract] -> foreground_objects_3* -> [tool_1 compose] -> blended_scene_3
 */
export async function editSceneRegion(
  input: { environment: string; region: Rect; instruction: string; layout: VideoLayout },
  step: StepFn,
): Promise<{ environment: HTMLCanvasElement; foreground: ForegroundObject[] }> {
  step('model_4 modify: regenerating the outlined region');
  const base = await imageToCanvas(input.environment);
  // Show the model where the region is (dashed outline on a copy; the outline is not part of the result).
  const [marked, mctx] = makeCanvas();
  mctx.drawImage(base, 0, 0);
  const r = px(input.region);
  mctx.setLineDash([8, 6]);
  mctx.lineWidth = 3;
  mctx.strokeStyle = '#00ffff';
  mctx.strokeRect(r.x, r.y, r.w, r.h);
  const svg = await api.editRegion({ environment: toJpeg(marked, 0.9), region: input.region, instruction: input.instruction });
  const patch = await svgToCanvas(svg, Math.max(8, Math.round(r.w)), Math.max(8, Math.round(r.h)));
  const environment = await pastePatch(base, patch, r);
  step('model_5 extract: re-segmenting foreground objects');
  const foreground = await extractForeground(environment, undefined, input.layout);
  step('tool_1 compose: compositing participants');
  commitScene(environment, undefined, foreground, input.layout);
  return { environment, foreground };
}

/**
 * Process 6 — Adjust Participant Placement.
 *  [human modify] video_layout_1 -> video_layout_2 (dragging on the Stage)
 *  [tool_1 modify] video_layout_2 -> video_layout_3 (automatic placement relative to foreground objects)
 *  [tool_1 compose] -> blended_scene_4 (Stage render loop)
 */
export function adjustPlacement(layout: VideoLayout, movedId: string | null, foreground: ForegroundObject[], snap: boolean): VideoLayout {
  if (!snap) return layout;
  if (movedId) return { ...layout, [movedId]: seatBehind(layout[movedId], foreground) };
  return autoLayout(layout, foreground);
}

/**
 * Process 7 — Restore Previous Environment.
 *  scene_history_1* -> [human select] -> saved_design_1 -> [tool_1 extract] -> recalled_environment_1 + recalled_layout_1
 *  -> [tool_1 compose] -> recalled_scene_1
 */
export function restoreDesign(saved: SavedDesign) {
  // tool_1 extract: pull the environment and layout out of the saved record; participants no longer present are dropped,
  // participants who joined later keep their current position.
  const current = store.room.layout;
  const recalledLayout: VideoLayout = {};
  for (const id of Object.keys(current)) recalledLayout[id] = saved.layout[id] ?? current[id];
  // tool_1 compose
  store.send({ type: 'scene', environment: { png: saved.environment, svg: saved.svg, historyId: saved.id }, foreground: saved.foreground, layout: recalledLayout });
}
