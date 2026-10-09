// Processes 7 (generate & render charts), 8 (revise evidence & settings), 9 (animations), 10 (adjust animations).
import { useEffect, useRef, useState } from 'react';
import { useProject, type Project } from '../store';
import { usePipeline } from '../pipeline';
import { useChartBundle, type ChartBundle } from '../hooks';
import { highlightJson } from '../lib/chart';
import { MontagePlayer, composeVisualizationClip } from '../lib/video';
import { STAGE } from '../lib/animation';
import { ANIMATION_EFFECTS, type AnimationEffect, type AnimationPlan, type ChartSettings, type ScriptClip, type Table } from '../../../shared/types';
import { Busy, Empty, ErrorBox } from './common';

export function ChartView() {
  const { project } = useProject();
  const { auto, setAuto } = usePipeline();
  const { script, chartData } = project;
  if (!script) return <Empty>Construct the narrative script first (Narrative tab).</Empty>;
  const clips = script.clips.filter((c) => chartData[c.id]);
  if (!clips.length) return <Empty>No chart data yet — retrieve or upload financial data (Data tab).</Empty>;
  return (
    <div className="view">
      <div className="row">
        <label className="check"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Generate charts and animations automatically when their inputs are ready</label>
      </div>
      {clips.map((c) => <ChartClipCard key={c.id} clip={c} />)}
    </div>
  );
}

function ChartClipCard({ clip }: { clip: ScriptClip }) {
  const { project } = useProject();
  const { pending, errors, generateChart, generateAnimations } = usePipeline();
  const { bundle, error } = useChartBundle(project, clip.id);
  const chart = project.charts[clip.id];
  const anim = project.animations[clip.id];
  const [showSpec, setShowSpec] = useState(false);
  const [tab, setTab] = useState<'chart' | 'revise' | 'animate'>('chart');

  return (
    <section className="panel">
      <h2>{clip.heading} <span className={`tag attr-${clip.attribute}`}>{clip.attribute}</span></h2>
      <div className="row">
        <span className="seg">
          <button className={tab === 'chart' ? 'on' : ''} onClick={() => setTab('chart')}>Chart</button>
          <button className={tab === 'revise' ? 'on' : ''} disabled={!chart} onClick={() => setTab('revise')}>Revise data & settings</button>
          <button className={tab === 'animate' ? 'on' : ''} disabled={!chart} onClick={() => setTab('animate')}>Annotations & animation</button>
        </span>
        <span className="spacer" />
        {chart && <span className={`badge check-${chart.check.status}`} title={chart.check.errors.join('\n')}>spec_check: {chart.check.status}</span>}
        {chart?.revised && <span className="badge">revised (chart_2)</span>}
      </div>
      {pending[`chart:${clip.id}`] && <Busy label={pending[`chart:${clip.id}`]} />}
      <ErrorBox error={errors[`chart:${clip.id}`] ?? error} />

      {tab === 'chart' && (
        <>
          {bundle && <div className="chart-svg" dangerouslySetInnerHTML={{ __html: bundle.rendered.svg }} />}
          <div className="row">
            <button className="ghost" onClick={() => setShowSpec((s) => !s)} disabled={!chart}>{showSpec ? 'Hide' : 'Show'} chart code</button>
            <span className="spacer" />
            <button className="primary" disabled={!!pending[`chart:${clip.id}`]} onClick={() => generateChart(clip.id)}>{chart ? 'Regenerate chart' : 'Generate chart'}</button>
          </div>
          {showSpec && chart && <pre className="code" dangerouslySetInnerHTML={{ __html: highlightJson(chart.spec) }} />}
          {chart && chart.check.errors.length > 0 && <div className="warn small">Validator: {chart.check.errors.join(' · ')}</div>}
        </>
      )}
      {tab === 'revise' && chart && <RevisePanel clip={clip} />}
      {tab === 'animate' && chart && (
        <>
          {pending[`anim:${clip.id}`] && <Busy label={pending[`anim:${clip.id}`]} />}
          <ErrorBox error={errors[`anim:${clip.id}`] ?? null} />
          {bundle && anim && <AnimatedChart clip={clip} bundle={bundle} project={project} />}
          {anim && bundle && <PlanEditor clip={clip} bundle={bundle} />}
          <div className="row">
            <span className="spacer" />
            <button className="ghost" disabled={!!pending[`anim:${clip.id}`]} onClick={() => generateAnimations(clip.id)}>{anim ? 'Regenerate animation plan' : 'Generate animations'}</button>
          </div>
        </>
      )}
    </section>
  );
}

/** Process 8 — [human modify] chart_data_1 -> chart_data_2 + chart_settings, then [tool_3 execute] -> chart_2 */
function RevisePanel({ clip }: { clip: ScriptClip }) {
  const { project, update } = useProject();
  const original: Table = project.chartDataOriginal[clip.id];
  const current: Table = project.chartData[clip.id];
  const chart = project.charts[clip.id];
  const key = (r: Record<string, unknown>) => JSON.stringify(original.columns.map((c) => r[c]));
  const [rows, setRows] = useState<Set<string>>(() => new Set(current.rows.map(key)));
  const [cols, setCols] = useState<Set<string>>(() => new Set(current.columns));
  const [s, setS] = useState<ChartSettings>(chart.settings);

  function apply() {
    const columns = original.columns.filter((c) => cols.has(c));
    const data: Table = {
      columns,
      rows: original.rows.filter((r) => rows.has(key(r))).map((r) => Object.fromEntries(columns.map((c) => [c, r[c]]))),
    };
    update((p) => ({
      chartData: { ...p.chartData, [clip.id]: data },
      charts: { ...p.charts, [clip.id]: { ...p.charts[clip.id], settings: s, revised: true } },
      // animations stay bound to the spec but must re-bind to the new scenegraph — this happens automatically.
    }));
  }
  function revert() {
    update((p) => ({
      chartData: { ...p.chartData, [clip.id]: original },
      charts: { ...p.charts, [clip.id]: { ...p.charts[clip.id], settings: { ...s, chartType: 'auto', color: '' }, revised: false } },
    }));
    setRows(new Set(original.rows.map(key)));
    setCols(new Set(original.columns));
    setS({ ...s, chartType: 'auto', color: '' });
  }

  return (
    <div className="revise">
      <div className="row top">
        <div className="grow">
          <h3>Table filters <small>chart_data</small></h3>
          <div className="table-wrap">
            <table className="grid data">
              <thead>
                <tr>
                  <th />
                  {original.columns.map((c) => (
                    <th key={c}><label className="check"><input type="checkbox" checked={cols.has(c)} onChange={(e) => { const n = new Set(cols); e.target.checked ? n.add(c) : n.delete(c); setCols(n); }} /> {c}</label></th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {original.rows.map((r, i) => {
                  const k = key(r);
                  return (
                    <tr key={i} className={rows.has(k) ? '' : 'muted'}>
                      <td><input type="checkbox" checked={rows.has(k)} onChange={(e) => { const n = new Set(rows); e.target.checked ? n.add(k) : n.delete(k); setRows(n); }} /></td>
                      {original.columns.map((c) => <td key={c} className={typeof r[c] === 'number' ? 'num' : ''}>{String(r[c] ?? '')}</td>)}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
        <div className="settings">
          <h3>Chart settings <small>chart_settings</small></h3>
          <label>Chart type
            <select value={s.chartType} onChange={(e) => setS({ ...s, chartType: e.target.value as ChartSettings['chartType'] })}>
              {['auto', 'bar', 'line', 'area', 'point'].map((t) => <option key={t}>{t}</option>)}
            </select>
          </label>
          <label>Colour <span className="row"><input type="color" value={s.color || '#2563eb'} onChange={(e) => setS({ ...s, color: e.target.value })} /> <button className="ghost" onClick={() => setS({ ...s, color: '' })}>model's</button></span></label>
          <label>Title <input value={s.title} onChange={(e) => setS({ ...s, title: e.target.value })} /></label>
          <label className="check"><input type="checkbox" checked={s.showLabels} onChange={(e) => setS({ ...s, showLabels: e.target.checked })} /> Value labels</label>
        </div>
      </div>
      <div className="row">
        <button className="ghost" onClick={revert}>Revert to recommended</button>
        <span className="spacer" />
        <button className="primary" disabled={rows.size === 0 || cols.size < 2} onClick={apply}>Render with changes</button>
      </div>
    </div>
  );
}

/** animated_chart — [tool_5 execute] preview with narration audio */
export function AnimatedChart({ clip, bundle, project, boxesOverride }: { clip: ScriptClip; bundle: ChartBundle; project: Project; boxesOverride?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const playerRef = useRef<MontagePlayer | null>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const boxes = boxesOverride === false ? [] : project.annotationLayouts[clip.id] ?? [];

  useEffect(() => {
    const vc = composeVisualizationClip(clip, bundle.stage, bundle.bound, bundle.timeline, boxes);
    const p = new MontagePlayer(canvasRef.current!, [vc]);
    p.onTime = (t) => setTime(t);
    playerRef.current = p;
    const t0 = bundle.timeline.entries[0] ? bundle.timeline.entries[0].start + bundle.timeline.entries[0].duration * 0.8 : 0;
    p.drawAt(t0);
    return () => p.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bundle, JSON.stringify(boxes)]);

  async function toggle() {
    const p = playerRef.current!;
    if (playing) {
      p.stop();
      setPlaying(false);
      return;
    }
    setPlaying(true);
    await p.play();
    setPlaying(false);
  }

  return (
    <div className="player">
      <canvas ref={canvasRef} width={STAGE.w} height={STAGE.h} />
      <div className="row">
        <button className="primary" onClick={toggle}>{playing ? '■ Stop' : '▶ Play animated chart'}</button>
        <input type="range" className="grow" min={0} max={bundle.timeline.total} step={0.05} value={time}
          onChange={(e) => { const t = +e.target.value; setTime(t); playerRef.current?.drawAt(t); }} />
        <span className="small">{time.toFixed(1)} / {bundle.timeline.total.toFixed(1)} s</span>
      </div>
    </div>
  );
}

/** Process 10 — [human modify] animation_plans_1 -> animation_plans_2 */
function PlanEditor({ clip, bundle }: { clip: ScriptClip; bundle: ChartBundle }) {
  const { project } = useProject();
  const { renarrate, pending } = usePipeline();
  const anim = project.animations[clip.id];
  const [plans, setPlans] = useState<AnimationPlan[]>(anim.plans);
  useEffect(() => setPlans(anim.plans), [anim.plans]);
  const table = project.chartData[clip.id];
  const edit = (i: number, patch: Partial<AnimationPlan>) => setPlans((ps) => ps.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const dirty = JSON.stringify(plans) !== JSON.stringify(anim.plans);

  return (
    <div className="plans">
      <h3>Annotations, targets and effects <small>animation_plans · bound_animations · word_timings</small></h3>
      <table className="grid">
        <thead><tr><th>Narration</th><th>Annotation</th><th>Target</th><th>Effect</th><th>Bound</th></tr></thead>
        <tbody>
          {plans.map((p, i) => {
            const b = bundle.bound.find((x) => x.plan.id === p.id);
            const seg = anim.segments.find((s) => s.planId === p.id);
            const values = [...new Set(table.rows.map((r) => String(r[p.target.field] ?? '')))];
            return (
              <tr key={p.id}>
                <td><textarea rows={3} value={p.narration} onChange={(e) => edit(i, { narration: e.target.value })} />
                  {seg && <div className="small">{seg.duration.toFixed(1)}s {seg.url ? '' : '(silent)'}</div>}</td>
                <td><input value={p.annotation} onChange={(e) => edit(i, { annotation: e.target.value })} /></td>
                <td>
                  <select value={p.target.field} onChange={(e) => edit(i, { target: { field: e.target.value, values: [] } })}>
                    {table.columns.map((c) => <option key={c}>{c}</option>)}
                  </select>
                  <div className="chips">
                    {values.map((v) => {
                      const on = p.target.values.map(String).includes(v);
                      return <button key={v} className={`chip ${on ? 'on' : ''}`} onClick={() => edit(i, { target: { ...p.target, values: on ? p.target.values.filter((x) => String(x) !== v) : [...p.target.values, v] } })}>{v}</button>;
                    })}
                  </div>
                </td>
                <td>
                  <select value={p.effect} onChange={(e) => edit(i, { effect: e.target.value as AnimationEffect })}>
                    {ANIMATION_EFFECTS.map((x) => <option key={x}>{x}</option>)}
                  </select>
                </td>
                <td>{b ? (b.bound ? `${b.itemIds.length || 'all'} mark(s)` : <span className="warn-text">no match → whole chart</span>) : '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="row">
        <button className="ghost" onClick={() => setPlans(anim.plansOriginal)}>Reset to generated</button>
        <span className="spacer" />
        <button className="primary" disabled={!dirty || !!pending[`anim:${clip.id}`]} onClick={() => renarrate(clip.id, plans)}>Apply & re-narrate</button>
      </div>
      {JSON.stringify(anim.plans) !== JSON.stringify(anim.plansOriginal) && <div className="hint">Edited plans (animation_plans_2); the generated plans are kept.</div>}
    </div>
  );
}
