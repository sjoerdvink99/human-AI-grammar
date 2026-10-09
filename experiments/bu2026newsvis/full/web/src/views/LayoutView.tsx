// Process 11 (Lay out narrative clips) and process 12 (Lay out visualization clips).
import { useEffect, useRef, useState } from 'react';
import { post } from '../api';
import { useProject, useTask, type Project } from '../store';
import { computeSaliency, saliencyToDataUrl } from '../lib/saliency';
import { extractSalientRegion, measureAnnotation, optimizeAnnotationLayout, selectNarrativeLayout, captionRect } from '../lib/layout';
import { STAGE, INTRO, drawChartFrame, toStage } from '../lib/animation';
import { loadImage, MontagePlayer, composeNarrativeClip, composeVisualizationClip } from '../lib/video';
import { buildChartBundle } from '../hooks';
import type { NarrationSegment, ScriptClip } from '../../../shared/types';
import { Busy, Empty, ErrorBox } from './common';

const norm = (s: string) => s.split(/\s+/).filter(Boolean).join(' ');

/** Narration for narrative clips (tool_4, used inside tool_7 compose); re-synthesized only when the narration text changed. */
export async function ensureNarrativeNarration(p: Project): Promise<Record<string, NarrationSegment>> {
  const out = { ...p.narrativeNarration };
  const need = (p.script?.clips ?? []).filter((c) => {
    const seg = out[c.id];
    return !seg || seg.words.map((w) => w.word).join(' ') !== norm(c.narration);
  });
  if (need.length) {
    const { segments } = await post<{ segments: NarrationSegment[] }>('/api/tts', { items: need.map((c) => ({ id: c.id, text: norm(c.narration) })) });
    for (const s of segments) out[s.planId] = s;
  }
  return out;
}

export function LayoutView() {
  const { project, update } = useProject();
  const { busy, error, run } = useTask();
  const [heatmaps, setHeatmaps] = useState<Record<string, string>>({}); // saliency_maps / chart_saliency (display)
  const ranOnce = useRef(false);
  const { script, illustrations, animations } = project;

  const narrativeReady = !!script && script.clips.every((c) => illustrations[c.id]);
  const vizClipIds = script?.clips.filter((c) => animations[c.id]).map((c) => c.id) ?? [];

  // Process 11: [model_3 extract] -> [tool_6 extract] -> [tool_6 select] -> (tool_7 compose in the preview/export)
  const layoutNarrative = () =>
    run('model_3 extract — computing illustration saliency…', async (step) => {
      const regions: Project['salientRegions'] = {};
      const layouts: Project['narrativeLayouts'] = {};
      const maps: Record<string, string> = {};
      for (const c of script!.clips) {
        const ill = illustrations[c.id];
        if (!ill) continue;
        const img = await loadImage(ill.url);
        const sal = computeSaliency(img, img.naturalWidth || STAGE.w, img.naturalHeight || STAGE.h); // saliency_maps
        maps[c.id] = saliencyToDataUrl(sal);
        const region = extractSalientRegion(sal); // salient_regions
        regions[c.id] = region;
        layouts[c.id] = selectNarrativeLayout(sal, region, (img.naturalWidth || 16) / (img.naturalHeight || 9)); // narrative_layouts
      }
      setHeatmaps((h) => ({ ...h, ...maps }));
      step('tool_7 compose — narrating narrative clips…');
      const narrativeNarration = await ensureNarrativeNarration(project);
      update(() => ({ salientRegions: regions, narrativeLayouts: layouts, narrativeNarration }));
    });

  // Process 12: [model_3 extract] -> [tool_6 select] -> (tool_7 compose in the preview/export)
  const layoutVisualization = () =>
    run('model_3 extract — computing chart saliency…', async (step) => {
      const layouts: Project['annotationLayouts'] = {};
      const maps: Record<string, string> = {};
      const canvas = document.createElement('canvas');
      canvas.width = STAGE.w;
      canvas.height = STAGE.h;
      const ctx = canvas.getContext('2d')!;
      for (const id of vizClipIds) {
        const clip = script!.clips.find((c) => c.id === id)!;
        const b = await buildChartBundle(project, id);
        if (!b) continue;
        drawChartFrame(ctx, b.stage, clip.heading, [], [], [], INTRO); // chart_1 on the stage
        const sal = computeSaliency(canvas, STAGE.w, STAGE.h); // chart_saliency
        maps[`chart:${id}`] = saliencyToDataUrl(sal);
        step('tool_6 select — optimising annotation placement…');
        const marks = b.rendered.scenegraph.filter((i) => i.markType !== 'text').map((i) => toStage(b.stage, i.bounds));
        layouts[id] = optimizeAnnotationLayout(
          b.bound.map((x) => ({ planId: x.plan.id, target: x.union, size: measureAnnotation(ctx, x.plan.annotation) })),
          marks,
          sal,
          STAGE,
        );
      }
      setHeatmaps((h) => ({ ...h, ...maps }));
      update((p) => ({ annotationLayouts: { ...p.annotationLayouts, ...layouts } }));
    });

  // triggers: "When illustrated script sections are available" / "For each annotated chart"
  useEffect(() => {
    if (ranOnce.current) return;
    ranOnce.current = true;
    (async () => {
      if (narrativeReady) await layoutNarrative();
      if (vizClipIds.length) await layoutVisualization();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!script) return <Empty>Construct the narrative script first (Narrative tab).</Empty>;

  return (
    <div className="view">
      <section className="panel">
        <div className="row">
          <h2 className="grow">Clip layout <small>saliency_maps · salient_regions · narrative_layouts · chart_saliency · annotation_layouts</small></h2>
          <button className="ghost" disabled={!!busy || !narrativeReady} onClick={layoutNarrative}>Lay out narrative clips</button>
          <button className="ghost" disabled={!!busy || !vizClipIds.length} onClick={layoutVisualization}>Lay out visualization clips</button>
        </div>
        {!narrativeReady && <div className="warn">Every script clip needs an illustration before narrative clips can be laid out.</div>}
        {!vizClipIds.length && <div className="hint">No animated charts yet — visualization clips will be skipped.</div>}
        {busy && <Busy label={busy} />}
        <ErrorBox error={error} />
      </section>

      {script.clips.map((c) => (
        <section key={c.id} className="panel">
          <h2>{c.heading}</h2>
          <div className="layout-row">
            {project.narrativeLayouts[c.id] && illustrations[c.id] && (
              <div className="layout-col">
                <h3>Narrative clip</h3>
                <div className="sal-pair">
                  <SaliencyOverlay src={heatmaps[c.id]} fallback={illustrations[c.id].url} region={project.salientRegions[c.id]} caption={project.narrativeLayouts[c.id].caption} />
                  <div className="small">
                    caption: <b>{project.narrativeLayouts[c.id].caption}</b> · motion: <b>{project.narrativeLayouts[c.id].motion}</b>
                    <br />costs: {Object.entries(project.narrativeLayouts[c.id].scores).map(([k, v]) => `${k} ${v}`).join(' · ')}
                  </div>
                </div>
                <ClipPreview kind="narrative" clip={c} />
              </div>
            )}
            {project.annotationLayouts[c.id] && animations[c.id] && (
              <div className="layout-col">
                <h3>Visualization clip</h3>
                {heatmaps[`chart:${c.id}`] && <img className="heat" src={heatmaps[`chart:${c.id}`]} alt="chart saliency" />}
                <ClipPreview kind="visualization" clip={c} />
              </div>
            )}
          </div>
        </section>
      ))}
    </div>
  );
}

function SaliencyOverlay({ src, fallback, region, caption }: { src?: string; fallback: string; region?: { x: number; y: number; w: number; h: number }; caption: Parameters<typeof captionRect>[0] }) {
  const cr = captionRect(caption);
  return (
    <div className="sal-overlay">
      <img src={src ?? fallback} alt="saliency" />
      {region && <div className="sal-region" style={{ left: `${region.x * 100}%`, top: `${region.y * 100}%`, width: `${region.w * 100}%`, height: `${region.h * 100}%` }} />}
      <div className="sal-caption" style={{ left: `${cr.x * 100}%`, top: `${cr.y * 100}%`, width: `${cr.w * 100}%`, height: `${cr.h * 100}%` }} />
    </div>
  );
}

/** narrative_clips / visualization_clips preview — [tool_7 compose] */
function ClipPreview({ kind, clip }: { kind: 'narrative' | 'visualization'; clip: ScriptClip }) {
  const { project } = useProject();
  const ref = useRef<HTMLCanvasElement>(null);
  const player = useRef<MontagePlayer | null>(null);
  const [playing, setPlaying] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const composed =
          kind === 'narrative'
            ? await composeNarrativeClip(clip, project.illustrations[clip.id].url, project.narrativeLayouts[clip.id], project.narrativeNarration[clip.id])
            : await (async () => {
                const b = await buildChartBundle(project, clip.id);
                if (!b) throw new Error('chart unavailable');
                return composeVisualizationClip(clip, b.stage, b.bound, b.timeline, project.annotationLayouts[clip.id] ?? []);
              })();
        if (!live) return;
        player.current?.stop();
        player.current = new MontagePlayer(ref.current!, [composed]);
        player.current.drawAt(composed.duration * 0.6);
      } catch (e) {
        setErr((e as Error).message);
      }
    })();
    return () => {
      live = false;
      player.current?.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, clip, project.illustrations[clip.id], project.narrativeLayouts[clip.id], project.narrativeNarration[clip.id], project.annotationLayouts[clip.id], project.charts[clip.id], project.animations[clip.id]]);

  return (
    <div className="player small-player">
      <canvas ref={ref} width={STAGE.w} height={STAGE.h} />
      <button className="ghost" onClick={async () => {
        if (!player.current) return;
        if (playing) { player.current.stop(); setPlaying(false); return; }
        setPlaying(true); await player.current.play(); setPlaying(false);
      }}>{playing ? '■ Stop' : '▶ Preview clip'}</button>
      <ErrorBox error={err} />
    </div>
  );
}
