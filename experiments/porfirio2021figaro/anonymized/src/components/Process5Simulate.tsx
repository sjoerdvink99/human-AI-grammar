import { useEffect, useRef, useState } from 'react';
import type { StepProps } from '../App';
import { api, audioUrl } from '../api';
import { executeProgram, positionAt, type ExecutionResult } from '../tool5_runtime';
import PlanView from './PlanView';
import TourGraphView from './TourGraphView';

/** Process 5: (r13) -> [tool_1 translate] -> (r14 program) -> [tool_5 execute] -> (r15 trajectory) + (r16 audio)* */
export default function Process5Simulate({ project, setProject }: StepProps) {
  const [result, setResult] = useState<ExecutionResult | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const raf = useRef<number | undefined>(undefined);
  const audios = useRef<HTMLAudioElement[]>([]);

  const stop = () => {
    if (raf.current) cancelAnimationFrame(raf.current);
    audios.current.forEach((a) => a.pause());
    audios.current = [];
    setPlaying(false);
  };
  useEffect(() => stop, []);

  const run = async () => {
    stop();
    setError(null);
    setResult(null);
    try {
      setBusy('Translating graph to program (tool_1)…');
      const p = await api('p5/translate', {});
      setProject(p);
      setBusy('Executing program and rendering spatial audio (tool_5)…');
      const r = await executeProgram(p.r14!, (clipId) => {
        const c = p.r5.find((x) => x.id === clipId);
        return c && audioUrl(c.file);
      });
      setResult(r);
      setT(0);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const play = () => {
    if (!result) return;
    stop();
    setPlaying(true);
    const t0 = performance.now() - t * 1000;
    const started = new Set<number>(result.audio.map((a, i) => (a.startT < t ? i : -1)).filter((i) => i >= 0));
    const tick = () => {
      const now = (performance.now() - t0) / 1000;
      setT(Math.min(now, result.duration));
      result.audio.forEach((a, i) => {
        if (!started.has(i) && now >= a.startT) {
          started.add(i);
          const el = new Audio(a.url);
          el.play().catch(() => undefined);
          audios.current.push(el);
        }
      });
      if (now < result.duration) raf.current = requestAnimationFrame(tick);
      else setPlaying(false);
    };
    raf.current = requestAnimationFrame(tick);
  };

  const pos = result && positionAt(result.trajectory, t);
  const current = result?.audio.filter((a) => a.startT <= t).at(-1);

  return (
    <section className="split">
      <div className="panel">
        <h2>5 · Simulate</h2>
        <p className="hint">The tour graph is turned into a walking script; running it moves a virtual visitor through the plan and renders each clip as heard from their position (left/right pan, distance gain).</p>
        <button className="primary" disabled={!!busy} onClick={run}>{result ? 'Run again' : 'Run simulation'}</button>
        {busy && <p className="muted"><span className="spinner" /> {busy}</p>}
        {error && <p className="error">{error}</p>}
        {project.r14 && (
          <>
            <h3>Program (r14)</h3>
            <pre className="code">{project.r14.source}</pre>
          </>
        )}
        {result && (
          <>
            <h3>Rendered audio (r16)</h3>
            <ul className="rendered">
              {result.audio.map((a) => (
                <li key={a.zoneId} className={current === a ? 'sel' : ''}>
                  <div className="li-head"><b>{a.zoneId}</b> <span className="muted">at {a.startT.toFixed(1)}s · pan {a.pan} · gain {a.gain}</span></div>
                  <audio controls src={a.url} />
                </li>
              ))}
            </ul>
            <details>
              <summary>Execution log</summary>
              <pre className="code small">{result.log.join('\n')}</pre>
            </details>
          </>
        )}
      </div>
      <div className="stage">
        {project.r1 && project.r2 && (
          <PlanView plan={project.r1} image={project.r2} className="dim">
            {project.r13 && <TourGraphView graph={project.r13} active={current && `node_${current.zoneId}`} />}
            {result && (
              <>
                <polyline points={result.trajectory.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke="#e4572e" strokeWidth={3} strokeDasharray="2 6" strokeLinecap="round" />
                {pos && (
                  <g>
                    <circle cx={pos[0]} cy={pos[1]} r={11} fill="#e4572e" stroke="#fff" strokeWidth={3} />
                    <path d={`M${pos[0]},${pos[1] - 24} l-6,10 h12 z`} fill="#e4572e" />
                  </g>
                )}
              </>
            )}
          </PlanView>
        )}
        {result && (
          <div className="transport">
            {playing ? <button onClick={stop}>❚❚ Pause</button> : <button className="primary" onClick={play}>▶ Play walk</button>}
            <input type="range" min={0} max={result.duration} step={0.1} value={t} onChange={(e) => { stop(); setT(+e.target.value); }} />
            <span className="muted">{t.toFixed(1)} / {result.duration.toFixed(1)} s</span>
          </div>
        )}
        {result && <p className="muted">Trajectory (r15): {result.trajectory.length} waypoints. Visitor faces up the plan; clips to the right are panned right.</p>}
      </div>
    </section>
  );
}
