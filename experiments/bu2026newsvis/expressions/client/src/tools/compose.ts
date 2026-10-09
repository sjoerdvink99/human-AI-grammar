import type { Script, Illustration, TextLayout, NarrativeClip, VisualizationClip, BoundAnimation, NarrationSegment, WordTimings, Clip } from '../../../shared/types.ts';

const readSeconds = (text: string) => Math.max(3, text.split(/\s+/).filter(Boolean).length / 2.6 + 1);

/** tool_7 compose (process 11): illustrations + script + narrative layouts -> narrative clips */
export function composeNarrativeClips(script: Script, illustrations: Illustration[], layouts: Record<string, TextLayout>): NarrativeClip[] {
  return script.sections.flatMap((s) => {
    const ill = illustrations.find((i) => i.sectionId === s.id);
    if (!ill || !layouts[ill.id]) return [];
    return [{ kind: 'narrative' as const, id: `nc-${s.id}`, sectionId: s.id, svg: ill.svg, text: s.narration, layout: layouts[ill.id], duration: readSeconds(s.narration) }];
  });
}

/** tool_7 compose (process 12): animated chart + bound animations + annotation layouts -> visualization clips */
export function composeVisualizationClips(bound: BoundAnimation[], layouts: Record<string, TextLayout>, segments: NarrationSegment[], timings: WordTimings[]): VisualizationClip[] {
  return bound.map((b) => {
    const seg = segments.find((s) => s.planId === b.plan.id);
    return {
      kind: 'visualization' as const, id: `vc-${b.plan.id}`, sectionId: b.plan.sectionId, planId: b.plan.id,
      text: b.plan.narration, layout: layouts[b.plan.id] ?? { textBox: { x: 0.03, y: 0.03, w: 0.4, h: 0.12 }, anchor: null },
      duration: (seg?.duration ?? readSeconds(b.plan.narration)) + 0.6, audioUrl: seg?.url ?? null,
      words: timings.find((t) => t.planId === b.plan.id)?.words ?? [],
    };
  });
}

/** tool_7 compose (process 13): narrative clips + visualization clips -> data video (ordered by script section). */
export function composeVideo(narrative: NarrativeClip[], visual: VisualizationClip[], sectionOrder: string[]): Clip[] {
  const order = (id: string) => { const i = sectionOrder.indexOf(id); return i < 0 ? 1e6 : i; };
  const sections = [...new Set([...narrative, ...visual].map((c) => c.sectionId))].sort((a, b) => order(a) - order(b));
  return sections.flatMap((s) => [...narrative.filter((c) => c.sectionId === s), ...visual.filter((c) => c.sectionId === s)]);
}
