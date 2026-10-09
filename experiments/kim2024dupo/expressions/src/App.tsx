import { useMemo, useState } from 'react';
import type { ChartSettings, Constraints, Data, Design, EditRequest, PropagationControls, Rule, Suggestion, TargetDevice } from './types';
import { SAMPLES } from './data/samples';
import { DataPanel } from './components/DataPanel';
import { TargetPanel } from './components/TargetPanel';
import { ChartView } from './components/ChartView';
import { EditPanel } from './components/EditPanel';
import { PipelineInspector, SuggestionCard } from './components/SuggestionGallery';
import { DEVICES, acceptSuggestion, buildSourceDesign, composeBranch, composeWorkingDesign } from './engine/design';
import { runAlteration, runExploration, type PipelineResult } from './engine/pipeline';
import { DEFAULT_CONSTRAINTS, addExclusions, extractExcludedRules } from './engine/constraints';
import { editRequestToRule, matchQuickEdits, propagateEdit, type QuickEdit } from './engine/edits';
import { applyRules, formatRule } from './engine/rules';

const nextFrame = () => new Promise((r) => setTimeout(r, 20));

export default function App() {
  // P1 representations
  const [data, setData] = useState<Data>(SAMPLES[0].data);
  const [chartSettings, setChartSettings] = useState<ChartSettings>(SAMPLES[0].settings);
  const [sourceDesign, setSourceDesign] = useState<Design | null>(null);
  // P2 representations
  const [targetDevice, setTargetDevice] = useState<TargetDevice>(DEVICES[0]);
  const [constraints, setConstraints] = useState<Constraints>(DEFAULT_CONSTRAINTS);
  const [workingVersions, setWorkingVersions] = useState<Design[]>([]); // working_design_1, _2, _3 …
  const [exploration, setExploration] = useState<PipelineResult | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(new Set()); // P8 hidden suggestions
  // P3 representations
  const [focusId, setFocusId] = useState<string | null>(null); // exploration_focus
  const [alteration, setAlteration] = useState<PipelineResult | null>(null);
  // P5 / P6 / P7 representations
  const [branches, setBranches] = useState<Design[]>([]); // branched_design_n
  const [editRule, setEditRule] = useState<Rule | null>(null);
  const [quickEdits, setQuickEdits] = useState<QuickEdit[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [log, setLog] = useState<string[]>([]);

  const working = workingVersions[workingVersions.length - 1] ?? null;
  const previousWorking = workingVersions.length > 1 ? workingVersions[workingVersions.length - 2] : null;
  const explorationDesigns = useMemo(() => exploration?.selected.filter((s) => !hidden.has(s.design.id)) ?? [], [exploration, hidden]);
  const note = (m: string) => setLog((l) => [m, ...l].slice(0, 30));

  // P1 · [tool_1 execute] + [tool_5 translate]
  function createSource() {
    const s = buildSourceDesign(data, chartSettings);
    setSourceDesign(s);
    setWorkingVersions([]);
    setExploration(null);
    setAlteration(null);
    setBranches([]);
    setEditRule(null);
    setQuickEdits([]);
    setHidden(new Set());
    note('Created source design');
  }

  // P2 · [tool_1 compose] … [tool_5 translate]
  async function explore(reset = false) {
    if (!sourceDesign) return;
    setBusy('explore');
    await nextFrame();
    let w = working;
    if (reset || !w || w.device.width !== targetDevice.width || w.device.height !== targetDevice.height) {
      w = composeWorkingDesign(sourceDesign, targetDevice);
      setWorkingVersions([w]);
      setBranches([]);
      setEditRule(null);
      setQuickEdits([]);
    }
    const result = runExploration(w, constraints);
    setExploration(result);
    setHidden(new Set());
    setAlteration(null);
    setFocusId(null);
    note(`Exploration: ${result.candidates.length} answer sets, showing top ${result.selected.length}`);
    setBusy(null);
  }

  // P3 · [human select] exploration_focus → alteration pipeline
  async function exploreAlterations(focus: Suggestion) {
    if (!sourceDesign) return;
    setFocusId(focus.design.id);
    setBusy('alter');
    await nextFrame();
    const result = runAlteration(sourceDesign, focus.design, constraints);
    setAlteration(result);
    note(`Alterations of ${focus.design.label}: ${result.candidates.length} answer sets`);
    setBusy(null);
  }

  // P4 · [human select] accepted_suggestion → [tool_1 modify] working_design_{n+1}
  function accept(s: Suggestion) {
    if (!working) return;
    const next = acceptSuggestion(working, s.design);
    setWorkingVersions((v) => [...v, next]);
    note(`Accepted ${s.design.label} → working design v${next.version}`);
  }

  // P5 · [human select] chosen_alteration → [tool_1 compose] branched_design
  function branch(s: Suggestion) {
    if (!working) return;
    const b = composeBranch(working, s.design, branches.length + 1);
    setBranches((bs) => [...bs, b]);
    note(`Branched ${s.design.label} as ${b.label}`);
  }

  // P6 · [tool_1 translate] edit_rule → [tool_4 execute] propagate; then P7 · [tool_2 match]
  function applyEdit(req: EditRequest, controls: PropagationControls): string | null {
    if (!working) return 'No working design yet';
    let rule: Rule;
    try {
      rule = editRequestToRule(req);
    } catch (e) {
      return (e as Error).message;
    }
    const all = [working, ...branches];
    const updated = propagateEdit(rule, working, all, controls);
    const [w2, ...b2] = updated;
    if (w2 !== working) setWorkingVersions((v) => [...v, w2]);
    setBranches(b2);
    setEditRule(rule);
    setQuickEdits(matchQuickEdits(w2, rule, targetDevice));
    note(`Edit ${formatRule(rule)} on ${updated.filter((d, i) => d !== all[i]).length} artboard(s)`);
    return null;
  }

  // P7 · [human select] quick_edit_rule → [tool_4 execute] working_design_{n+1}
  function applyQuickEdit(q: QuickEdit) {
    if (!working) return;
    const next = { ...applyRules(working, [q.rule]), version: working.version + 1 };
    setWorkingVersions((v) => [...v, next]);
    setQuickEdits((qs) => qs.filter((x) => x !== q));
    note(`Quick edit ${formatRule(q.rule)} → working design v${next.version}`);
  }

  // P8 · [human select] hidden_suggestion → [tool_2 extract] → [tool_2 modify] constraints_{n+1}
  function hide(s: Suggestion) {
    const excluded = extractExcludedRules(s.design, explorationDesigns.map((e) => e.design), constraints);
    setConstraints(addExclusions(constraints, excluded));
    setHidden((h) => new Set([...h, s.design.id]));
    note(`Hid ${s.design.label}; excluded ${excluded.join(', ') || '(nothing new)'}`);
  }

  function revertWorking() {
    setWorkingVersions((v) => (v.length > 1 ? v.slice(0, -1) : v));
  }

  return (
    <div className="app">
      <header>
        <h1>Responsive chart designer</h1>
        <span className="muted">Adapt a desktop chart to other devices by searching over transformation rules</span>
      </header>
      <div className="layout">
        <aside className="left">
          <DataPanel data={data} settings={chartSettings}
            onData={(d, s) => { setData(d); setChartSettings(s); }}
            onSettings={setChartSettings} onCreate={createSource} />
          <TargetPanel device={targetDevice} constraints={constraints} onDevice={setTargetDevice}
            onConstraints={setConstraints} onExplore={() => explore(false)} disabled={!sourceDesign} busy={busy === 'explore'} />
          {log.length > 0 && (
            <section className="panel">
              <h2>Activity</h2>
              <ul className="log">{log.map((l, i) => <li key={i}>{l}</li>)}</ul>
            </section>
          )}
        </aside>

        <main>
          {!sourceDesign && <div className="empty">Choose data and chart settings, then click <b>Create source design</b>.</div>}
          {sourceDesign && (
            <div className="artboards">
              <div className="artboard">
                <div className="artboard-head"><strong>{sourceDesign.label}</strong></div>
                <ChartView design={sourceDesign} displayWidth={Math.min(560, sourceDesign.device.width)} />
              </div>
              {working && (
                <div className="artboard">
                  <div className="artboard-head">
                    <strong>{working.label}</strong>
                    <span className="muted">v{working.version}</span>
                    {previousWorking && <button onClick={revertWorking}>Revert to v{previousWorking.version}</button>}
                    <button onClick={() => explore(true)} title="Compose the working design again from the source">Reset from source</button>
                  </div>
                  <div className="versions">
                    <ChartView design={working} displayWidth={Math.min(300, working.device.width)} />
                    {previousWorking && (
                      <div className="prev">
                        <div className="muted">previous (v{previousWorking.version})</div>
                        <ChartView design={previousWorking} displayWidth={140} />
                      </div>
                    )}
                  </div>
                  {working.rules.length > 0 && (
                    <details className="rules"><summary>Applied rules ({working.rules.length})</summary>
                      <pre className="code">{working.rules.map(formatRule).join('\n')}</pre>
                    </details>
                  )}
                </div>
              )}
              {branches.map((b) => (
                <div className="artboard" key={b.id}>
                  <div className="artboard-head">
                    <strong>{b.label}</strong><span className="muted">v{b.version}</span>
                    <button onClick={() => setBranches((bs) => bs.filter((x) => x.id !== b.id))}>Remove</button>
                  </div>
                  <ChartView design={b} displayWidth={Math.min(300, b.device.width)} />
                  <details className="rules"><summary>Rules ({b.rules.length})</summary>
                    <pre className="code">{b.rules.map(formatRule).join('\n')}</pre>
                  </details>
                </div>
              ))}
            </div>
          )}
          {working && (
            <EditPanel artboards={[working, ...branches]} lastEditRule={editRule} quickEdits={quickEdits}
              onApplyEdit={applyEdit} onQuickEdit={applyQuickEdit} />
          )}
        </main>

        <aside className="right">
          <section className="panel">
            <h2><span className="step">3</span> Suggestions</h2>
            {!exploration && <div className="muted">Run an exploration to see responsive suggestions.</div>}
            {exploration && <PipelineInspector result={exploration} title="Exploration" />}
            <div className="gallery">
              {explorationDesigns.map((s) => (
                <SuggestionCard key={s.design.id} s={s} highlight={s.design.id === focusId} actions={<>
                  <button className="primary" onClick={() => accept(s)} title="Apply to the working design">Accept</button>
                  <button onClick={() => exploreAlterations(s)} disabled={busy === 'alter'} title="Search for close variations">Alterations</button>
                  <button onClick={() => hide(s)} title="Hide and exclude its rules from future explorations">Hide</button>
                </>} />
              ))}
            </div>
            {exploration && hidden.size > 0 && (
              <button onClick={() => explore(false)}>Re-explore with updated constraints (v{constraints.version})</button>
            )}
          </section>
          {(alteration || busy === 'alter') && (
            <section className="panel">
              <h2><span className="step">4</span> Alterations{focusId && exploration ? ` of ${exploration.selected.find((s) => s.design.id === focusId)?.design.label ?? ''}` : ''}</h2>
              {busy === 'alter' && <div className="muted">Searching…</div>}
              {alteration && <PipelineInspector result={alteration} title="Alteration" />}
              <div className="gallery">
                {alteration?.selected.map((s) => (
                  <SuggestionCard key={s.design.id} s={s} actions={
                    <button className="primary" onClick={() => branch(s)} title="Add as a new artboard">Branch</button>
                  } />
                ))}
              </div>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
