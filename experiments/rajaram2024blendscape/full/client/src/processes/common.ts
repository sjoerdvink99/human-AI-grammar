// Steps shared by several processes.
import { api } from '../api';
import { plausibleForeground } from '../../../shared/geometry';
import { makeCanvas, toPng } from '../imaging';
import { store } from '../store';
import type { ForegroundObject, PromptDetails, SavedDesign, VideoLayout } from '../../../shared/types';
import { STAGE_H, STAGE_W } from '../../../shared/types';

export type StepFn = (label: string) => void;

/** tool_1 compose: prompt_details (+ the instruction text) -> generation_prompt / image_prompt / restyle_prompt. */
export function composePrompt(parts: { activity?: string; theme?: string; instruction?: string }, d: PromptDetails): string {
  const subject = [parts.activity && `a shared virtual room for ${parts.activity}`, parts.theme && `${parts.theme} theme`, parts.instruction].filter(Boolean).join(', ');
  return [
    subject || 'a shared virtual meeting room',
    `containing ${d.objects.join(', ')}`,
    `style: ${d.style.join(', ')}`,
    d.lighting && `lighting: ${d.lighting}`,
    d.palette.length ? `colour palette: ${d.palette.join(', ')}` : '',
    'wide-angle eye-level view, coherent perspective, high detail',
  ].filter(Boolean).join('; ');
}

/** model_5 extract + tool_1 cut: segments foreground objects from an environment and cuts them out as layers. */
export async function extractForeground(env: HTMLCanvasElement, svg: string | undefined, layout: VideoLayout): Promise<ForegroundObject[]> {
  const polys = plausibleForeground(await api.segment({ environment: toPng(env), svg, layout }), layout);
  return polys.map((poly) => {
    const [c, ctx] = makeCanvas(STAGE_W, STAGE_H);
    ctx.beginPath();
    poly.points.forEach(([x, y], i) => (i ? ctx.lineTo(x * STAGE_W, y * STAGE_H) : ctx.moveTo(x * STAGE_W, y * STAGE_H)));
    ctx.closePath();
    ctx.save();
    ctx.clip();
    ctx.drawImage(env, 0, 0);
    ctx.restore();
    return { ...poly, png: toPng(c) };
  });
}

/** tool_1 compose: makes an environment + foreground layers the shared scene that every participant sees. */
export function commitScene(env: HTMLCanvasElement, svg: string | undefined, foreground: ForegroundObject[], layout?: VideoLayout, historyId?: string) {
  store.send({ type: 'scene', environment: { png: toPng(env), svg, historyId }, foreground, layout });
}

/** tool_1 compose (process 2, last step): adds the design to scene_history. */
export function saveToHistory(d: Omit<SavedDesign, 'id' | 'time'>): SavedDesign {
  const design: SavedDesign = { ...d, id: `h-${Date.now().toString(36)}`, time: Date.now() };
  store.send({ type: 'history-add', design });
  return design;
}

export async function withBusy<T>(label: string, fn: () => Promise<T>): Promise<T> {
  store.send({ type: 'busy', label });
  try { return await fn(); } finally { store.send({ type: 'busy', label: null }); }
}
