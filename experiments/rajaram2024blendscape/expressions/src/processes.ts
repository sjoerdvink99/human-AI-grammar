// The seven processes of the design, one function each. Every step reports itself through
// `trace` using the design's actor/operation and output identifiers.
import { api } from './api';
import {
  composePrompt,
  cutObjects,
  fillHole,
  loadImage,
  maskBackgrounds,
  outlineRegion,
  overlayBackgrounds,
  pasteRegion,
  svgToCanvas,
  toSceneImage,
} from './tools';
import {
  FEED_H,
  FEED_W,
  SCENE_H,
  SCENE_W,
  type Background,
  type CompositionSettings,
  type FgObject,
  type PromptDetails,
  type Region,
  type RestyleSettings,
  type SavedDesign,
  type VideoLayout,
} from './types';

export type Trace = (step: string, output: string) => void;

// ---- shared tail: model_5 extract -> foreground_objects* (tool_1 compose happens live in SceneCanvas) ----
async function extractForeground(environment: string, trace: Trace, out: string): Promise<FgObject[]> {
  trace('[model_5 extract]', `${out}*`);
  const { objects } = await api.foreground(environment, SCENE_W, SCENE_H);
  return cutObjects(environment, objects);
}

// ---------------- Process 1 ----------------
/** [model_2 modify]~ : video_backgrounds_1* -> video_backgrounds_2* */
export async function p1FillBackgrounds(
  backgrounds1: (Background & { hole: HTMLCanvasElement })[],
  trace: Trace,
): Promise<Background[]> {
  trace('[model_2 modify]~', 'video_backgrounds_2*');
  return Promise.all(
    backgrounds1.map(async (bg) => {
      const { svg } = await api.fillBackground(bg.image, FEED_W, FEED_H);
      const filled = await svgToCanvas(svg, FEED_W, FEED_H);
      return { participantId: bg.participantId, image: await fillHole(bg.image, filled, bg.hole), version: 2 as const };
    }),
  );
}

// ---------------- Process 2 ----------------
export interface BlendResult {
  maskedComposite: string;
  promptDetails: PromptDetails;
  generationPrompt: string;
  environment: string;
  foreground: FgObject[];
  saved: SavedDesign;
}

export async function p2Blend(
  input: {
    backgrounds: Background[];
    activity: string;
    theme: string;
    settings: CompositionSettings;
    layout: VideoLayout;
  },
  trace: Trace,
  partial: (r: Partial<BlendResult>) => void,
): Promise<BlendResult> {
  trace('[tool_1 translate]', 'masked_backgrounds_1*');
  const { masked, composite } = await maskBackgrounds(input.backgrounds, input.layout, input.settings);
  partial({ maskedComposite: composite });

  trace('[model_1 expand]~', 'prompt_details_1');
  const promptDetails = await api.expand({
    kind: 'blend',
    activity: input.activity,
    theme: input.theme,
    settings: { style: input.settings.style },
    participantCount: input.layout.length,
  });
  partial({ promptDetails });

  trace('[tool_1 compose]', 'generation_prompt_1');
  const generationPrompt = composePrompt(promptDetails, `A shared space for "${input.activity}" themed "${input.theme}"`);
  partial({ generationPrompt });

  trace('[model_2 generate]~', 'blended_environment_1');
  const { svg } = await api.generate(composite, generationPrompt, SCENE_W, SCENE_H);
  const envCanvas = await svgToCanvas(svg, SCENE_W, SCENE_H);
  const environment = overlayBackgrounds(envCanvas, masked, input.settings.preserveBackgrounds);
  partial({ environment });

  const foreground = await extractForeground(environment, trace, 'foreground_objects_1');
  partial({ foreground });
  trace('[tool_1 compose]', 'blended_scene_1');

  trace('[tool_1 compose]', 'scene_history_1*');
  const saved = await api.save({
    activity: input.activity,
    theme: input.theme,
    prompt: generationPrompt,
    environment,
    layout: input.layout,
  });
  return { maskedComposite: composite, promptDetails, generationPrompt, environment, foreground, saved };
}

// ---------------- Process 3 ----------------
export async function p3Upload(
  input: {
    uploaded: string;
    activity: string;
    theme: string;
    settings: CompositionSettings;
    participantCount: number;
  },
  trace: Trace,
  partial: (r: { promptDetails?: PromptDetails; imagePrompt?: string }) => void,
) {
  trace('[model_1 expand]~', 'prompt_details_2');
  const promptDetails = await api.expand({
    kind: 'upload',
    activity: input.activity,
    theme: input.theme,
    settings: { style: input.settings.style },
    participantCount: input.participantCount,
  });
  partial({ promptDetails });
  trace('[tool_1 compose]', 'image_prompt_1');
  const imagePrompt = composePrompt(promptDetails, `A shared space for "${input.activity}" themed "${input.theme}"`);
  partial({ imagePrompt });
  trace('[model_3 modify]~', 'uploaded_environment_2');
  const source = await toSceneImage(input.uploaded);
  const { svg } = await api.modify(source, imagePrompt, input.settings.strength, SCENE_W, SCENE_H);
  const environment = (await svgToCanvas(svg, SCENE_W, SCENE_H)).toDataURL('image/png');
  const foreground = await extractForeground(environment, trace, 'prior_foreground_objects_1');
  trace('[tool_1 compose]', 'uploaded_scene_1');
  return { environment, foreground, promptDetails, imagePrompt };
}

// ---------------- Process 4 ----------------
export async function p4Restyle(
  input: { environment: string; instruction: string; settings: RestyleSettings; outLabel: string },
  trace: Trace,
  partial: (r: { promptDetails?: PromptDetails; restylePrompt?: string }) => void,
) {
  trace('[model_1 expand]~', 'prompt_details_3');
  const promptDetails = await api.expand({ kind: 'restyle', instruction: input.instruction, settings: input.settings });
  partial({ promptDetails });
  trace('[tool_1 compose]', 'restyle_prompt_1');
  const restylePrompt = composePrompt(promptDetails, `Restyle: ${input.instruction}`);
  partial({ restylePrompt });
  trace('[model_3 modify]~', input.outLabel);
  const { svg } = await api.modify(input.environment, restylePrompt, input.settings.strength, SCENE_W, SCENE_H);
  const environment = (await svgToCanvas(svg, SCENE_W, SCENE_H)).toDataURL('image/png');
  const foreground = await extractForeground(environment, trace, 'foreground_objects_2');
  trace('[tool_1 compose]', 'blended_scene_2');
  return { environment, foreground, promptDetails, restylePrompt };
}

// ---------------- Process 5 ----------------
export async function p5EditRegion(
  input: { environment: string; region: Region; instruction: string; outLabel: string },
  trace: Trace,
) {
  trace('[model_4 modify]~', input.outLabel);
  const outlined = await outlineRegion(input.environment, input.region);
  const { svg } = await api.inpaint(outlined, input.region, input.instruction);
  const patch = await svgToCanvas(svg, Math.round(input.region.w), Math.round(input.region.h));
  const environment = await pasteRegion(input.environment, patch, input.region);
  const foreground = await extractForeground(environment, trace, 'foreground_objects_3');
  trace('[tool_1 compose]', 'blended_scene_3');
  return { environment, foreground };
}

// ---------------- Process 7 ----------------
/** [tool_1 extract] saved_design_1 -> recalled_environment_1 + recalled_layout_1 */
export async function p7Recall(saved: SavedDesign, participantIds: string[], trace: Trace) {
  trace('[tool_1 extract]', 'recalled_environment_1 + recalled_layout_1');
  const img = await loadImage(saved.environment);
  const c = document.createElement('canvas');
  c.width = SCENE_W;
  c.height = SCENE_H;
  c.getContext('2d')!.drawImage(img, 0, 0, SCENE_W, SCENE_H);
  const environment = c.toDataURL('image/png');
  // participant ids are per session, so saved slots are reassigned to current participants in order
  const layout: VideoLayout = saved.layout
    .slice(0, participantIds.length)
    .map((s, i) => ({ ...s, participantId: participantIds[i] }));
  trace('[tool_1 compose]', 'recalled_scene_1');
  return { environment, layout };
}
