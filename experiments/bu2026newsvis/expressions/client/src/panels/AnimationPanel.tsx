import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import type { View } from 'vega';
import { useApp, currentScript, currentChartData, currentPlans } from '../store.ts';
import { post } from '../api.ts';
import { useTask, Status, Step } from '../components/common.tsx';
import { ChartPlayer } from '../components/ChartPlayer.tsx';
import { fieldValues } from '../tools/vega.ts';
import { extractScenegraph, countNodes, type SceneIndex } from '../tools/scenegraph.ts';
import { bindAnimations } from '../tools/animation.ts';
import { ANIMATION_EFFECTS, EFFECT_DESCRIPTIONS, type AnimationPlan, type NarrationSegment, type WordTimings, type SceneNode, type AnimationEffect } from '../../../shared/types.ts';

/** Process 9 (animation planning → animated chart) and Process 10 (human modify plans → re-narrate → re-execute). */
export function AnimationPanel() {
  const s = useApp();
  const script = currentScript(s);
  const data = currentChartData(s);
  const plans = currentPlans(s);
  const { busy, error, run } = useTask();
  const live = useRef<{ view: View; scene: SceneIndex; svg: SVGSVGElement | null } | null>(null);
  const [liveTick, setLiveTick] = useState(0);

  if (!script || !s.vega_spec || !data || s.spec_check?.verdict !== 'valid') return <div className="panel empty">Create a valid chart first (tab 3).</div>;

  /** tool_4 translate: plans -> narration segments + word timings */
  const narrate = async (ps: AnimationPlan[]) =>
    post<{ narration_segments: NarrationSegment[]; word_timings: WordTimings[] }>('tts', { plans: ps.map((p) => ({ id: p.id, narration: p.narration })) });

  const waitForLive = async () => {
    for (let i = 0; i < 50 && !live.current; i++) await new Promise((r) => setTimeout(r, 100));
    if (!live.current) throw new Error('Chart is not rendered');
    return live.current;
  };

  const generate = () => run('model_1 generate (animation plans)', async () => {
    const { animation_plans } = await post<{ animation_plans: AnimationPlan[] }>('animation-plans', {
      vega_spec: s.vega_spec, script, financial_knowledge: s.financial_knowledge, field_values: fieldValues(data),
    });
    const { view, svg } = await waitForLive();
    const scene = extractScenegraph(view, svg); // tool_3 translate
    const bound_animations = bindAnimations(animation_plans, scene, view, s.vega_spec!, data); // tool_5 match
    const tts = await narrate(animation_plans); // tool_4 translate
    s.set({ animation_plan_versions: [animation_plans], scenegraph: scene.root, bound_animations, ...tts }); // → tool_5 execute (player)
  });

  const applyEdits = (edited: AnimationPlan[]) => run('tool_4 translate (narration)', async () => {
    const tts = await narrate(edited);
    const { view, svg } = await waitForLive();
    const scene = extractScenegraph(view, svg);
    const bound_animations = bindAnimations(edited, scene, view, s.vega_spec!, data);
    s.set({ animation_plan_versions: [...s.animation_plan_versions, edited], bound_animations, ...tts });
  });

  return (
    <div className="panel two-col wide-right">
      <section className="col">
        <div className="row">
          <button className="primary" disabled={!!busy} onClick={generate}>{plans.length ? 'Regenerate animation plans' : 'Generate animated chart'}</button>
        </div>
        <Step op="model_1 generate → tool_3 translate → tool_5 match → tool_4 translate → tool_5 execute" />
        <Status busy={busy} error={error} />
        <details>
          <summary>Animation effect library ({ANIMATION_EFFECTS.length})</summary>
          <ul>{ANIMATION_EFFECTS.map((e) => <li key={e}><b>{e}</b> — {EFFECT_DESCRIPTIONS[e]}</li>)}</ul>
        </details>
        {plans.length > 0 && <PlanEditor key={s.animation_plan_versions.length} plans={plans} onApply={applyEdits} busy={!!busy} />}
      </section>
      <section className="col">
        <h2>Animated chart <small>{s.animation_plan_versions.length > 1 ? `animated_chart_2 (plans v${s.animation_plan_versions.length})` : plans.length ? 'animated_chart_1' : 'static'}</small></h2>
        <ChartPlayer spec={s.vega_spec} data={data} settings={s.chart_settings} bound={s.bound_animations}
          segments={s.narration_segments} timings={s.word_timings}
          onReady={(view, scene, svg) => { live.current = { view, scene, svg }; setLiveTick((t) => t + 1); }} />
        {s.bound_animations.length > 0 && (
          <table className="bind-table">
            <thead><tr><th>#</th><th>effect</th><th>target</th><th>bound items</th><th>audio</th></tr></thead>
            <tbody>{s.bound_animations.map((b, i) => {
              const seg = s.narration_segments.find((x) => x.planId === b.plan.id);
              return <tr key={b.plan.id} className={!b.itemIds.length && !b.points?.length ? 'warn' : ''}>
                <td>{i + 1}</td><td>{b.plan.effect}</td><td>{b.plan.target.field}={b.plan.target.values.join(', ') || '*'}</td>
                <td>{b.itemIds.length} marks{b.points?.length ? ` + ${b.points.length} points` : ''}</td>
                <td>{seg ? `${seg.duration.toFixed(1)}s${seg.url ? '' : ' (silent)'}` : '—'}</td>
              </tr>;
            })}</tbody>
          </table>
        )}
        {s.scenegraph && <SceneTree root={s.scenegraph} key={liveTick} />}
      </section>
    </div>
  );
}

/** Process 10: [human modify] animation_plans_1 -> animation_plans_2 */
function PlanEditor({ plans, onApply, busy }: { plans: AnimationPlan[]; onApply: (p: AnimationPlan[]) => void; busy: boolean }) {
  const s = useApp();
  const script = currentScript(s)!;
  const data = currentChartData(s)!;
  const [draft, setDraft] = useState(plans);
  useEffect(() => setDraft(plans), [plans]);
  const upd = (i: number, patch: Partial<AnimationPlan>) => setDraft(draft.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const dirty = JSON.stringify(draft) !== JSON.stringify(plans);
  const move = (i: number, d: number) => { const a = [...draft]; const [x] = a.splice(i, 1); a.splice(Math.max(0, Math.min(a.length, i + d)), 0, x); setDraft(a); };

  return (
    <div className="plan-editor">
      <h3>Animation plans <small>v{s.animation_plan_versions.length}</small> <Step op="human modify" /></h3>
      {draft.map((p, i) => (
        <div key={p.id} className="plan-card">
          <div className="row">
            <b>{i + 1}</b>
            <select value={p.sectionId} onChange={(e) => upd(i, { sectionId: e.target.value })}>{script.sections.map((x) => <option key={x.id} value={x.id}>{x.id} {x.heading}</option>)}</select>
            <select value={p.effect} onChange={(e) => upd(i, { effect: e.target.value as AnimationEffect })}>{ANIMATION_EFFECTS.map((e) => <option key={e}>{e}</option>)}</select>
            <span className="grow" />
            <button className="icon" onClick={() => move(i, -1)}>↑</button><button className="icon" onClick={() => move(i, 1)}>↓</button>
            <button className="icon" onClick={() => setDraft(draft.filter((_, j) => j !== i))}>✕</button>
          </div>
          <textarea rows={2} value={p.narration} onChange={(e) => upd(i, { narration: e.target.value })} />
          <div className="row">
            <label>Target <select value={p.target.field} onChange={(e) => upd(i, { target: { ...p.target, field: e.target.value } })}>{data.columns.map((c) => <option key={c}>{c}</option>)}</select></label>
            <input placeholder="values (comma-separated, empty = all)" value={p.target.values.join(', ')} style={{ flex: 1 }}
              onChange={(e) => upd(i, { target: { ...p.target, values: e.target.value.split(',').map((v) => v.trim()).filter(Boolean) } })} />
          </div>
          <input placeholder="annotation" value={p.annotation} onChange={(e) => upd(i, { annotation: e.target.value })} />
        </div>
      ))}
      <div className="row">
        <button onClick={() => setDraft([...draft, { id: `a${Date.now() % 1e6}`, sectionId: script.sections[0].id, narration: '', effect: 'highlight', target: { field: data.columns[0], values: [] }, annotation: '' }])}>+ Plan</button>
        <button className="primary" disabled={!dirty || busy || draft.some((p) => !p.narration.trim())} onClick={() => onApply(draft)}>Apply edits (re-narrate &amp; replay)</button>
        {s.animation_plan_versions.length > 1 && <button disabled={busy} onClick={() => onApply(s.animation_plan_versions[s.animation_plan_versions.length - 2])}>Revert to v{s.animation_plan_versions.length - 1}</button>}
      </div>
      <Step op="tool_4 translate → tool_5 execute" />
    </div>
  );
}

function SceneTree({ root }: { root: SceneNode }) {
  const render = (n: SceneNode, depth: number): React.ReactElement | null => {
    if (depth > 6) return null;
    const isItem = n.role === 'item';
    const kids = n.children;
    const label = isItem ? `${n.markType} item${n.datum ? ` ${JSON.stringify(n.datum).slice(0, 60)}` : ''}` : `${n.markType} mark · role=${n.role} · ${kids.length} items`;
    if (isItem && !kids.length) return null;
    const dataItems = kids.filter((k) => k.datum && !k.children.length).length;
    return (
      <li key={n.id}><code>{label}</code>
        {kids.length > 0 && <ul>{kids.map((k) => render(k, depth + 1))}{dataItems > 0 && <li className="hint">{dataItems} data items</li>}</ul>}
      </li>
    );
  };
  return <details className="scenegraph"><summary>Scenegraph ({countNodes(root)} nodes)</summary><ul>{render(root, 0)}</ul></details>;
}
