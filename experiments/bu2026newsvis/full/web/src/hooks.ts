import { useEffect, useState } from 'react';
import type { Project } from './store';
import { applyChartSettings, renderChart, type RenderedChart } from './lib/chart';
import { bindAnimations, buildTimeline, placeChart, type BoundAnimation, type ChartStage, type TimelineEntry } from './lib/animation';

export interface ChartBundle {
  rendered: RenderedChart; // chart (+ scenegraph)
  stage: ChartStage;
  bound: BoundAnimation[]; // bound_animations
  timeline: { entries: TimelineEntry[]; total: number };
}

/** Renders a clip's chart ([tool_3 execute] + [tool_3 translate]) and binds its animation plans ([tool_5 match]). */
export async function buildChartBundle(p: Project, clipId: string): Promise<ChartBundle | null> {
  const chart = p.charts[clipId];
  const table = p.chartData[clipId];
  if (!chart || !table) return null;
  const rendered = await renderChart(applyChartSettings(chart.spec, chart.settings), table);
  const stage = placeChart(rendered);
  const anim = p.animations[clipId];
  const bound = anim ? bindAnimations(anim.plans, stage) : [];
  const timeline = buildTimeline(bound, anim?.segments ?? []);
  return { rendered, stage, bound, timeline };
}

export function useChartBundle(p: Project, clipId: string) {
  const [bundle, setBundle] = useState<ChartBundle | null>(null);
  const [error, setError] = useState<string | null>(null);
  const chart = p.charts[clipId];
  const table = p.chartData[clipId];
  const anim = p.animations[clipId];
  useEffect(() => {
    let live = true;
    setError(null);
    buildChartBundle(p, clipId)
      .then((b) => live && setBundle(b))
      .catch((e) => live && (setError((e as Error).message), setBundle(null)));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chart, table, anim, clipId]);
  return { bundle, error };
}
