// Automatic triggers from the design's process descriptions:
//  - process 7: "When attribute-matched data is ready" -> generate a chart spec per clip
//  - process 9: "For a generated chart" -> generate animation plans + narration
// Also exposes the per-clip actions so views can (re)run them explicitly.
import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { post } from './api';
import { useProject } from './store';
import { defaultSettings, applyChartSettings } from './lib/chart';
import type { AnimationPlan, NarrationSegment, SpecCheck } from '../../shared/types';

type Pending = Record<string, string>; // key -> label
interface PipelineCtx {
  pending: Pending;
  errors: Record<string, string>;
  generateChart: (clipId: string) => Promise<void>;
  generateAnimations: (clipId: string) => Promise<void>;
  renarrate: (clipId: string, plans: AnimationPlan[]) => Promise<void>;
  auto: boolean;
  setAuto: (v: boolean) => void;
}
const Ctx = createContext<PipelineCtx | null>(null);

export function PipelineProvider({ children }: { children: React.ReactNode }) {
  const { project, update } = useProject();
  const [pending, setPending] = useState<Pending>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [auto, setAuto] = useState(true);
  const attempted = useRef(new Set<string>());
  const latest = useRef(project);
  latest.current = project;

  async function track(key: string, label: string, fn: () => Promise<void>) {
    setPending((p) => ({ ...p, [key]: label }));
    setErrors(({ [key]: _, ...rest }) => rest);
    try {
      await fn();
    } catch (e) {
      setErrors((x) => ({ ...x, [key]: (e as Error).message }));
    } finally {
      setPending(({ [key]: _, ...rest }) => rest);
    }
  }

  // Process 7: [model_1 generate]~ -> [tool_3 evaluate] (server); [tool_3 execute] happens when the chart is shown.
  const generateChart = (clipId: string) =>
    track(`chart:${clipId}`, 'model_1 generate — writing chart specification…', async () => {
      const p = latest.current;
      const clip = p.script?.clips.find((c) => c.id === clipId);
      const table = p.chartData[clipId];
      if (!clip || !table) throw new Error('No chart data for this clip');
      const r = await post<{ spec: any; check: SpecCheck }>('/api/charts/spec', { table, metaphor: p.metaphor || 'clean, sober financial-news style', clip });
      update((q) => ({
        charts: { ...q.charts, [clipId]: { spec: r.spec, check: r.check, settings: defaultSettings(r.spec, clip.heading), revised: false } },
        animations: Object.fromEntries(Object.entries(q.animations).filter(([k]) => k !== clipId)),
      }));
    });

  async function narrate(plans: AnimationPlan[]): Promise<NarrationSegment[]> {
    // [tool_4 translate]
    const { segments } = await post<{ segments: NarrationSegment[] }>('/api/tts', { items: plans.map((p) => ({ id: p.id, text: p.narration })) });
    return segments;
  }

  // Process 9: [model_1 generate]~ plans, then [tool_4 translate]; [tool_3 translate]/[tool_5 match]/[tool_5 execute] run in the browser view.
  const generateAnimations = (clipId: string) =>
    track(`anim:${clipId}`, 'model_1 generate — planning annotations and effects…', async () => {
      const p = latest.current;
      const clip = p.script?.clips.find((c) => c.id === clipId);
      const chart = p.charts[clipId];
      if (!clip || !chart || !p.script) throw new Error('Generate the chart first');
      const spec = applyChartSettings(chart.spec, chart.settings);
      const { plans } = await post<{ plans: AnimationPlan[] }>('/api/animations/plan', { spec, table: p.chartData[clipId], script: p.script, clip });
      setPending((x) => ({ ...x, [`anim:${clipId}`]: 'tool_4 translate — synthesizing narration…' }));
      const segments = await narrate(plans);
      update((q) => ({ animations: { ...q.animations, [clipId]: { plansOriginal: plans, plans, segments } } }));
    });

  // Process 10: [human modify] -> [tool_4 translate] -> [tool_5 execute]
  const renarrate = (clipId: string, plans: AnimationPlan[]) =>
    track(`anim:${clipId}`, 'tool_4 translate — updating narration…', async () => {
      const segments = await narrate(plans);
      update((q) => ({ animations: { ...q.animations, [clipId]: { ...q.animations[clipId], plans, segments } } }));
    });

  useEffect(() => {
    if (!auto || !project.script) return;
    for (const c of project.script.clips) {
      const k1 = `chart:${c.id}:${JSON.stringify(project.chartDataOriginal[c.id]?.rows.length ?? 0)}`;
      if (project.chartData[c.id] && !project.charts[c.id] && !pending[`chart:${c.id}`] && !attempted.current.has(k1)) {
        attempted.current.add(k1);
        generateChart(c.id);
      }
      const k2 = `anim:${c.id}:${project.charts[c.id]?.spec ? JSON.stringify(project.charts[c.id].spec).length : 0}`;
      if (project.charts[c.id] && !project.animations[c.id] && !pending[`anim:${c.id}`] && !attempted.current.has(k2)) {
        attempted.current.add(k2);
        generateAnimations(c.id);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, project.script, project.chartData, project.charts, project.animations, pending]);

  return <Ctx.Provider value={{ pending, errors, generateChart, generateAnimations, renarrate, auto, setAuto }}>{children}</Ctx.Provider>;
}

export function usePipeline() {
  const c = useContext(Ctx);
  if (!c) throw new Error('usePipeline outside provider');
  return c;
}
