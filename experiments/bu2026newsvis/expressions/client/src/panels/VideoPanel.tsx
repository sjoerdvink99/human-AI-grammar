import { useEffect, useRef, useState } from 'react';
import { useApp, currentScript, currentChartData } from '../store.ts';
import { post, pool } from '../api.ts';
import { useTask, Status, Step, SvgImage, SaliencyOverlay } from '../components/common.tsx';
import { ChartPlayer } from '../components/ChartPlayer.tsx';
import { extractRegions, selectNarrativeLayout, selectAnnotationLayout } from '../tools/layout.ts';
import { composeNarrativeClips, composeVisualizationClips, composeVideo } from '../tools/compose.ts';
import type { SaliencyGrid, Rect, TextLayout, Clip } from '../../../shared/types.ts';

const saliency = (svg: string, context: string) => post<{ saliency: SaliencyGrid }>('saliency', { svg, context }).then((r) => r.saliency);

function svgSize(svg: string): { w: number; h: number } {
  const w = Number(svg.match(/<svg[^>]*\swidth="([\d.]+)/)?.[1]), h = Number(svg.match(/<svg[^>]*\sheight="([\d.]+)/)?.[1]);
  if (w && h) return { w, h };
  const vb = svg.match(/viewBox="[\d.\s-]*?([\d.]+)\s+([\d.]+)"/);
  return vb ? { w: Number(vb[1]), h: Number(vb[2]) } : { w: 640, h: 400 };
}

/** Processes 11 (narrative clips), 12 (visualization clips) and 13 (data video). */
export function VideoPanel() {
  const s = useApp();
  const script = currentScript(s);
  const n = useTask(), v = useTask(), d = useTask();
  const [overlay, setOverlay] = useState(true);

  if (!script) return <div className="panel empty">Generate a script first (tab 1).</div>;
  const ready11 = s.illustrations.some((i) => i.svg);
  const ready12 = !!s.chart_svg && s.bound_animations.length > 0;

  /** P11: [model_3 extract] → [tool_6 extract] → [tool_6 select] → [tool_7 compose] */
  const composeNarrative = () => n.run('model_3 extract (saliency maps)', async () => {
    const ills = s.illustrations.filter((i) => i.svg);
    const maps: Record<string, SaliencyGrid> = {};
    await pool(ills, 3, async (ill) => { maps[ill.id] = await saliency(ill.svg, 'illustration for a video scene'); });
    const regions: Record<string, Rect[]> = {}, layouts: Record<string, TextLayout> = {};
    for (const ill of ills) {
      regions[ill.id] = extractRegions(maps[ill.id]);
      const text = script.sections.find((x) => x.id === ill.sectionId)?.narration ?? '';
      layouts[ill.id] = selectNarrativeLayout(maps[ill.id], regions[ill.id], text.length);
    }
    const narrative_clips = composeNarrativeClips(script, ills, layouts);
    s.set({ saliency_maps: maps, salient_regions: regions, narrative_layouts: layouts, narrative_clips });
  });

  /** P12: [model_3 extract] → [tool_6 select] → [tool_7 compose] */
  const composeVisual = () => v.run('model_3 extract (chart saliency)', async () => {
    const chart_saliency = await saliency(s.chart_svg!, 'a data chart; marks, lines, axes and titles are the content');
    const { w, h } = svgSize(s.chart_svg!);
    const layouts: Record<string, TextLayout> = {};
    for (const b of s.bound_animations) {
      const t = b.bounds ? { x: b.bounds.x / w, y: b.bounds.y / h, w: b.bounds.w / w, h: b.bounds.h / h } : null;
      layouts[b.plan.id] = selectAnnotationLayout(chart_saliency, t, (b.plan.annotation || b.plan.narration.slice(0, 60)).length);
    }
    const visualization_clips = composeVisualizationClips(s.bound_animations, layouts, s.narration_segments, s.word_timings);
    s.set({ chart_saliency, annotation_layouts: layouts, visualization_clips });
  });

  /** P13: [tool_7 compose] narrative_clips + visualization_clips → data_video */
  const composeAll = () => d.run('tool_7 compose (data video)', async () => {
    s.set({ data_video: composeVideo(s.narrative_clips, s.visualization_clips, script.sections.map((x) => x.id)) });
  });

  return (
    <div className="panel">
      <div className="two-col">
        <section className="col">
          <h2>Narrative clips</h2>
          <div className="row">
            <button className="primary" disabled={!ready11 || !!n.busy} onClick={composeNarrative}>Compose narrative clips</button>
            <Step op="model_3 extract → tool_6 extract → tool_6 select → tool_7 compose" />
          </div>
          {!ready11 && <p className="hint">Needs illustrations (tab 2).</p>}
          <Status busy={n.busy} error={n.error} />
          <label className="inline"><input type="checkbox" checked={overlay} onChange={(e) => setOverlay(e.target.checked)} /> show saliency, regions &amp; layout</label>
          <div className="gallery small">
            {s.narrative_clips.map((c) => {
              const ill = s.illustrations.find((i) => i.sectionId === c.sectionId);
              return (
                <figure key={c.id} className="thumb">
                  <div className="stack"><SvgImage svg={c.svg} />
                    {ill && <SaliencyOverlay show={overlay} grid={s.saliency_maps[ill.id]} regions={s.salient_regions[ill.id]} layout={c.layout} />}
                  </div>
                  <figcaption>{c.sectionId} · {c.duration.toFixed(1)}s</figcaption>
                </figure>
              );
            })}
          </div>
        </section>
        <section className="col">
          <h2>Visualization clips</h2>
          <div className="row">
            <button className="primary" disabled={!ready12 || !!v.busy} onClick={composeVisual}>Compose visualization clips</button>
            <Step op="model_3 extract → tool_6 select → tool_7 compose" />
          </div>
          {!ready12 && <p className="hint">Needs chart_1 (tab 3) and an animated chart (tab 4).</p>}
          <Status busy={v.busy} error={v.error} />
          {s.chart_svg && s.chart_saliency && (
            <div className="stack chart-sal"><SvgImage svg={s.chart_svg} />
              <SaliencyOverlay show={overlay} grid={s.chart_saliency} />
              {overlay && <svg className="overlay" viewBox="0 0 1 1" preserveAspectRatio="none">
                {Object.entries(s.annotation_layouts).map(([id, l]) => <g key={id}>
                  <rect x={l.textBox.x} y={l.textBox.y} width={l.textBox.w} height={l.textBox.h} fill="rgba(0,160,255,0.15)" stroke="#00a0ff" strokeWidth={0.003} />
                  {l.anchor && <line x1={l.textBox.x + l.textBox.w / 2} y1={l.textBox.y + l.textBox.h} x2={l.anchor.x} y2={l.anchor.y} stroke="#00a0ff" strokeWidth={0.003} />}
                </g>)}
              </svg>}
            </div>
          )}
          <ol className="clip-list">{s.visualization_clips.map((c) => <li key={c.id}>{c.sectionId} · {c.duration.toFixed(1)}s — {c.text}</li>)}</ol>
        </section>
      </div>
      <section className="video-section">
        <div className="row">
          <h2>Data video</h2>
          <button className="primary" disabled={!s.narrative_clips.length && !s.visualization_clips.length} onClick={composeAll}>Compose data video</button>
          <Step op="tool_7 compose" />
          <Status busy={d.busy} error={d.error} />
        </div>
        {s.data_video.length > 0 ? <VideoPlayer clips={s.data_video} /> : <div className="empty">Compose clips, then the video.</div>}
      </section>
    </div>
  );
}

/** data_video_1: plays the composed clip sequence. */
function VideoPlayer({ clips }: { clips: Clip[] }) {
  const s = useApp();
  const data = currentChartData(s);
  const [idx, setIdx] = useState(-1);
  const [runId, setRunId] = useState(0);
  const timer = useRef<number>(0);
  const total = clips.reduce((a, c) => a + c.duration, 0);
  const clip = idx >= 0 ? clips[idx] : null;
  const next = () => setIdx((i) => (i + 1 < clips.length ? i + 1 : -1));

  useEffect(() => {
    clearTimeout(timer.current);
    if (clip?.kind === 'narrative') timer.current = window.setTimeout(next, clip.duration * 1000);
    return () => clearTimeout(timer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idx, runId]);

  const go = (i: number) => { setIdx(i); setRunId((r) => r + 1); };

  return (
    <div className="video">
      <div className="stage">
        {!clip && <div className="cover" onClick={() => go(0)}><h1>{currentScript(s)?.title}</h1><button className="primary big">▶ Play data video ({total.toFixed(0)}s)</button></div>}
        {clip?.kind === 'narrative' && (
          <div className="nclip" key={`${clip.id}-${runId}`}>
            <SvgImage svg={clip.svg} className="kenburns" />
            <div className="ncaption" style={{ left: `${clip.layout.textBox.x * 100}%`, top: `${clip.layout.textBox.y * 100}%`, width: `${clip.layout.textBox.w * 100}%`, minHeight: `${clip.layout.textBox.h * 100}%` }}>
              {clip.text}
            </div>
          </div>
        )}
        {clip?.kind === 'visualization' && s.vega_spec && data && (
          <div className="vclip" key={`${clip.id}-${runId}`}>
            <ChartPlayer spec={s.vega_spec} data={data} settings={s.chart_settings} bound={s.bound_animations}
              segments={s.narration_segments} timings={s.word_timings} layouts={s.annotation_layouts}
              sequence={[clip.planId]} autoPlay controls={false} onEnd={next} />
          </div>
        )}
      </div>
      <div className="timeline">
        {clips.map((c, i) => (
          <div key={c.id} className={`tl-clip ${c.kind} ${i === idx ? 'on' : ''}`} style={{ flex: c.duration }} title={c.text} onClick={() => go(i)}>
            {c.kind === 'narrative' ? '🖼' : '📈'} {c.sectionId}
          </div>
        ))}
      </div>
      <div className="row">
        <button onClick={() => go(0)}>⏮ Restart</button>
        <button onClick={() => setIdx(-1)}>■ Stop</button>
        <span className="hint">{clip ? `clip ${idx + 1}/${clips.length}` : `${clips.length} clips`}</span>
      </div>
    </div>
  );
}
