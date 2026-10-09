// Process 13 — Compose and export financial data video: [tool_7 compose] narrative_clips + visualization_clips -> data_video.
import { useEffect, useRef, useState } from 'react';
import { useProject } from '../store';
import { buildChartBundle } from '../hooks';
import { STAGE } from '../lib/animation';
import { MontagePlayer, composeNarrativeClip, composeVisualizationClip, titleClip, type ComposedClip } from '../lib/video';
import { Busy, Empty, ErrorBox } from './common';

export function ExportView() {
  const { project } = useProject();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const player = useRef<MontagePlayer | null>(null);
  const [clips, setClips] = useState<ComposedClip[]>([]);
  const [state, setState] = useState<'idle' | 'composing' | 'playing' | 'recording'>('idle');
  const [time, setTime] = useState(0);
  const [video, setVideo] = useState<{ url: string; type: string } | null>(null); // data_video
  const [error, setError] = useState<string | null>(null);
  const { script } = project;

  const missingNarrative = script?.clips.filter((c) => !project.narrativeLayouts[c.id] || !project.illustrations[c.id]) ?? [];

  useEffect(() => {
    if (!script || missingNarrative.length) return;
    let live = true;
    setState('composing');
    (async () => {
      try {
        const out: ComposedClip[] = [titleClip(script.title, script.company)];
        for (const c of script.clips) {
          out.push(await composeNarrativeClip(c, project.illustrations[c.id].url, project.narrativeLayouts[c.id], project.narrativeNarration[c.id]));
          const layout = project.annotationLayouts[c.id];
          if (project.animations[c.id] && layout) {
            const b = await buildChartBundle(project, c.id);
            if (b) out.push(composeVisualizationClip(c, b.stage, b.bound, b.timeline, layout));
          }
        }
        if (!live) return;
        setClips(out);
        player.current?.stop();
        const p = new MontagePlayer(canvasRef.current!, out);
        p.onTime = (t) => setTime(t);
        player.current = p;
        p.drawAt(0.9);
        setState('idle');
      } catch (e) {
        setError((e as Error).message);
        setState('idle');
      }
    })();
    return () => {
      live = false;
      player.current?.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project]);

  if (!script) return <Empty>Construct the narrative script first (Narrative tab).</Empty>;
  if (missingNarrative.length)
    return <Empty>Narrative clips are not laid out yet for: {missingNarrative.map((c) => c.heading).join(', ')}. Generate illustrations, then open the Layout tab.</Empty>;

  const total = clips.reduce((s, c) => s + c.duration, 0);
  const starts = clips.map((_, i) => clips.slice(0, i).reduce((s, c) => s + c.duration, 0));

  async function play(from = 0) {
    if (!player.current) return;
    setState('playing');
    await player.current.play({ from });
    setState('idle');
  }
  async function record() {
    if (!player.current) return;
    setState('recording');
    setVideo(null);
    const blob = await player.current.play({ record: true });
    if (blob) setVideo({ url: URL.createObjectURL(blob), type: blob.type });
    setState('idle');
  }

  return (
    <div className="view">
      <section className="panel">
        <h2>Financial data video <small>narrative_clips + visualization_clips → data_video</small></h2>
        <div className="player">
          <canvas ref={canvasRef} width={STAGE.w} height={STAGE.h} />
          <div className="timeline">
            {clips.map((c, i) => (
              <button key={i} className={`tl-clip tl-${c.kind} ${time >= starts[i] && time < starts[i] + c.duration ? 'on' : ''}`}
                style={{ flexGrow: c.duration }} title={`${c.label} (${c.duration.toFixed(1)}s)`}
                onClick={() => { player.current?.stop(); setTime(starts[i]); player.current?.drawAt(starts[i] + 0.9); }}>
                {c.label}
              </button>
            ))}
          </div>
          <div className="row">
            {state === 'playing' || state === 'recording' ? (
              <button className="primary" onClick={() => player.current?.stop()}>■ Stop</button>
            ) : (
              <button className="primary" disabled={state !== 'idle' || !clips.length} onClick={() => play(time >= total ? 0 : time)}>▶ Preview video</button>
            )}
            <span className="small">{time.toFixed(1)} / {total.toFixed(1)} s · {clips.length} clips</span>
            <span className="spacer" />
            <button className="primary" disabled={state !== 'idle' || !clips.length} onClick={record}>● Render video</button>
          </div>
          {state === 'composing' && <Busy label="tool_7 compose — assembling clips…" />}
          {state === 'recording' && <Busy label="tool_7 compose — rendering the video in real time; keep this tab visible…" />}
          <ErrorBox error={error} />
        </div>
      </section>
      {video && (
        <section className="panel">
          <h2>Rendered video <small>data_video</small></h2>
          <video src={video.url} controls className="final" />
          <div className="row">
            <span className="spacer" />
            <a className="button primary" href={video.url} download={`${script.title.replace(/[^\w]+/g, '-').toLowerCase()}.${video.type.includes('mp4') ? 'mp4' : 'webm'}`}>Download</a>
          </div>
        </section>
      )}
    </div>
  );
}
