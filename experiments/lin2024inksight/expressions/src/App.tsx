import { useRef, useState } from 'react';
import { SAMPLE_CHARTS } from './data/samples';
import { useStore } from './state/store';
import type { Pt, Sketch } from './types';
import { ChartView, CHART_H, CHART_W } from './components/ChartView';
import { PipelinePanel, type CurrentRun } from './components/PipelinePanel';
import { CardList, SKETCH_COLORS } from './components/CardList';
import { HierarchyView } from './components/HierarchyView';
import { classifySketch } from './tools/classifySketch';
import { selectSubset } from './tools/selectSubset';
import { selectFactTypes } from './tools/selectFactTypes';
import { extractFacts } from './tools/extractFacts';
import { translateFacts } from './tools/translateFacts';
import { composeCard, uid } from './tools/composeCard';
import { subjectLabel } from './tools/subject';
import { requestDocumentation } from './api';

export default function App() {
  const { state, dispatch } = useStore();
  const spec = SAMPLE_CHARTS.find((c) => c.id === state.chartId) ?? SAMPLE_CHARTS[0];
  const [mode, setMode] = useState<'draw' | 'select'>('draw');
  const [run, setRun] = useState<CurrentRun | null>(null);
  const runRef = useRef(0);
  const sketches = state.sketches.filter((s) => s.chartId === spec.id);
  const nextColor = SKETCH_COLORS[state.sketches.filter((s) => s.chartId === spec.id).length % SKETCH_COLORS.length];

  /** process 1 — the model step plus compose; reused for regenerate */
  async function generate(base: CurrentRun, token: number) {
    setRun({ ...base, status: 'model', error: undefined });
    try {
      // [model modify]~ : draft_texts_1* → documentation_1
      const res = await requestDocumentation({
        chartTitle: spec.title,
        sketchType: base.sketchType,
        subject: subjectLabel(spec, base.subset.rows),
        draftTexts: base.drafts,
      });
      if (token !== runRef.current) return; // a newer sketch superseded this one
      let cardId = base.cardId;
      if (!cardId) {
        // [tool_4 compose] : documentation_1 + sketch_1 → documentation_cards_1* + sketches_1*
        const card = composeCard(spec, base.sketch, base.sketchType, base.subset, base.facts, base.drafts, res.documentation);
        dispatch({ type: 'addCard', card, sketch: base.sketch });
        cardId = card.id;
      } else {
        dispatch({ type: 'updateCard', id: cardId, patch: { text: res.documentation } });
      }
      setRun({
        ...base,
        status: 'done',
        generated: res.documentation,
        documentation: res.documentation,
        validated: res.validated,
        warning: res.warning,
        cardId,
      });
    } catch (e) {
      if (token !== runRef.current) return;
      setRun({ ...base, status: 'error', error: `Could not reach the model service: ${(e as Error).message}` });
    }
  }

  /** process 1 — triggered when the user finishes a stroke ([human select] → sketch_1) */
  function onSketch(points: Pt[]) {
    const token = ++runRef.current;
    dispatch({ type: 'selectCard', id: null });
    const sketch: Sketch = { id: uid('sketch'), chartId: spec.id, points, color: nextColor };
    const sketchType = classifySketch(points); // [tool_1 assign]
    const subset = selectSubset(spec, points, sketchType, CHART_W, CHART_H); // [tool_1 select]
    const factTypes = selectFactTypes(spec, sketchType, subset); // [tool_2 select]
    const facts = extractFacts(spec, subset, factTypes); // [tool_2 extract]
    const drafts = translateFacts(facts); // [tool_3 translate]
    const base: CurrentRun = { sketch, sketchType, subset, factTypes, facts, drafts, status: 'empty' };
    if (subset.rows.length === 0 || drafts.length === 0) {
      setRun(base);
      return;
    }
    void generate(base, token);
  }

  function onEdit(text: string) {
    if (!run) return;
    setRun({ ...run, documentation: text });
    if (run.cardId) dispatch({ type: 'updateCard', id: run.cardId, patch: { text } });
  }

  const selectedCard = state.cards.find((c) => c.id === state.selectedCardId);
  const highlight = selectedCard ? selectedCard.subsetIndices : run && run.sketch.chartId === spec.id ? run.subset.indices : [];
  const activeSketch = run && run.sketch.chartId === spec.id && !selectedCard ? run.sketch : null;

  return (
    <div className="app">
      <header>
        <h1>
          System&nbsp;X <span className="muted">· sketch on a chart to document what you see</span>
        </h1>
        <div className="row">
          <label htmlFor="chart">Chart</label>
          <select
            id="chart"
            value={spec.id}
            onChange={(e) => {
              runRef.current++;
              setRun(null);
              dispatch({ type: 'setChart', chartId: e.target.value });
            }}
          >
            {SAMPLE_CHARTS.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
          <button
            className="ghost small"
            onClick={() => {
              if (confirm('Remove all cards, sketches and groups?')) {
                setRun(null);
                dispatch({ type: 'reset' });
              }
            }}
          >
            Reset
          </button>
        </div>
      </header>

      <main>
        <div className="col chart-col">
          <section className="panel">
            <div className="panel-head">
              <h2>{spec.title}</h2>
              <div className="seg" role="group" aria-label="Interaction mode">
                <button className={mode === 'draw' ? 'on' : ''} onClick={() => setMode('draw')}>
                  ✎ Sketch
                </button>
                <button className={mode === 'select' ? 'on' : ''} onClick={() => setMode('select')}>
                  ☝ Select sketch
                </button>
              </div>
            </div>
            <ChartView
              spec={spec}
              sketches={sketches}
              activeSketch={activeSketch}
              selectedSketchId={selectedCard?.sketchId ?? null}
              highlight={highlight}
              mode={mode}
              drawColor={nextColor}
              onSketch={onSketch}
              onSketchClick={(sid) => {
                const c = state.cards.find((x) => x.sketchId === sid);
                if (c) dispatch({ type: 'selectCard', id: c.id });
              }}
            />
            <p className="muted small">
              {mode === 'draw'
                ? 'Tap a mark, circle a group, or draw a line along a stretch of the chart.'
                : 'Click a sketch to open its card.'}
            </p>
          </section>
        </div>

        <div className="col">
          <PipelinePanel
            spec={spec}
            run={run && run.sketch.chartId === spec.id ? run : null}
            onEdit={onEdit}
            onRevert={() => run?.generated !== undefined && onEdit(run.generated)}
            onRegenerate={() => run && void generate(run, ++runRef.current)}
            onDiscard={() => {
              runRef.current++;
              setRun(null);
            }}
          />
        </div>

        <div className="col">
          <CardList />
          <HierarchyView />
        </div>
      </main>
    </div>
  );
}
