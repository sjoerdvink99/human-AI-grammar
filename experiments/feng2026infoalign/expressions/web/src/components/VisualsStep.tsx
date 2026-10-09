import { post } from '../api';
import type { Action, AppState } from '../state';
import { useTask } from '../useTask';
import type { ChartSpec, Highlight, IconKeyword } from '../../../shared/types';
import { chartSvg } from '../../../shared/svg';
import { Status } from './Status';

interface Props {
  state: AppState;
  dispatch: (a: Action) => void;
  onNext: () => void;
}

const DEMO_PALETTE = ['#2563eb', '#f59e0b', '#10b981', '#ef4444', '#94a3b8'];

/** Process 2: units + labels -> [model_1 extract] highlights -> [model_1 generate]~ icon keywords
 *  -> [model_1 translate] charts -> [human modify] highlights, icon keywords */
export function VisualsStep({ state, dispatch, onNext }: Props) {
  const task = useTask();
  const { story_units, insight_labels } = state;

  const generateAll = () =>
    task.run('Selecting highlights…', async () => {
      const { highlights } = await post<{ highlights: Highlight[] }>('extract-highlights', { story_units, insight_labels });
      dispatch({ type: 'set', patch: { highlights } });
      await keywordsAndCharts(highlights);
    });

  async function keywordsAndCharts(highlights: Highlight[]) {
    const { icon_keywords } = await post<{ icon_keywords: IconKeyword[] }>('generate-icon-keywords', {
      story_units,
      insight_labels,
      highlights,
    });
    dispatch({ type: 'set', patch: { icon_keywords } });
    const { charts } = await post<{ charts: ChartSpec[] }>('translate-charts', { story_units, insight_labels, highlights, icon_keywords });
    dispatch({ type: 'set', patch: { charts, visualsRev: state.storyRev } });
  }

  const regenKeywords = () => task.run('Generating icon keywords and charts…', () => keywordsAndCharts(state.highlights));

  /** human modify highlights: select a span of the unit text, then set it as highlight */
  function setHighlightFromSelection(unitId: string) {
    const unit = story_units.find((u) => u.id === unitId);
    const sel = window.getSelection()?.toString().trim();
    if (!unit || !sel || !unit.text.includes(sel)) return;
    dispatch({ type: 'set', patch: { highlights: [...state.highlights.filter((h) => h.unitId !== unitId), { unitId, text: sel }] } });
  }
  function setKeyword(unitId: string, keyword: string) {
    dispatch({
      type: 'set',
      patch: {
        icon_keywords: [...state.icon_keywords.filter((k) => k.unitId !== unitId), { unitId, keyword }].sort(
          (a, b) => story_units.findIndex((u) => u.id === a.unitId) - story_units.findIndex((u) => u.id === b.unitId),
        ),
      },
    });
  }

  const generated = state.highlights.length > 0 || state.icon_keywords.length > 0;
  const stale = generated && state.visualsRev !== null && state.visualsRev !== state.storyRev;

  return (
    <div className="step">
      <section className="panel">
        <div className="row spread">
          <h2>2 · Highlights, icon keywords and charts</h2>
          <div className="row">
            <button className="primary" disabled={!!task.busy || story_units.length === 0} onClick={generateAll}>
              {generated ? 'Regenerate all' : 'Generate visuals'}
            </button>
            {generated && (
              <button disabled={!!task.busy} onClick={regenKeywords} title="Keep highlights, regenerate icon keywords and charts">
                Regenerate keywords + charts
              </button>
            )}
          </div>
        </div>
        <Status busy={task.busy} error={task.error} />
        {stale && <p className="warn">The story was edited after these visuals were generated. Regenerate to update them.</p>}
        {generated && (
          <p className="muted">
            To change a highlight, select words in the unit text and click “Use selection”. Icon keywords are editable.
          </p>
        )}
      </section>

      {generated && (
        <section className="panel">
          <table className="visuals">
            <thead>
              <tr>
                <th>Story unit (highlight)</th>
                <th>Icon keyword</th>
                <th>Chart</th>
              </tr>
            </thead>
            <tbody>
              {story_units.map((u) => {
                const hl = state.highlights.find((h) => h.unitId === u.id);
                const kw = state.icon_keywords.find((k) => k.unitId === u.id);
                const chart = state.charts.find((c) => c.unitId === u.id);
                const label = insight_labels.find((l) => l.unitId === u.id)?.label ?? 'other';
                const i = hl ? u.text.indexOf(hl.text) : -1;
                return (
                  <tr key={u.id}>
                    <td>
                      <span className={`label label-${label}`}>{label}</span>{' '}
                      <span className="unit-text">
                        {i >= 0 ? (
                          <>
                            {u.text.slice(0, i)}
                            <mark>{hl!.text}</mark>
                            {u.text.slice(i + hl!.text.length)}
                          </>
                        ) : (
                          u.text
                        )}
                      </span>
                      <div className="row">
                        <button className="small" onMouseDown={(e) => e.preventDefault()} onClick={() => setHighlightFromSelection(u.id)}>
                          Use selection
                        </button>
                        {hl && (
                          <button
                            className="small"
                            onClick={() => dispatch({ type: 'set', patch: { highlights: state.highlights.filter((h) => h.unitId !== u.id) } })}
                          >
                            Clear
                          </button>
                        )}
                      </div>
                    </td>
                    <td>
                      <input value={kw?.keyword ?? ''} placeholder="(none)" onChange={(e) => setKeyword(u.id, e.target.value)} />
                    </td>
                    <td className="chart-cell">
                      {chart ? (
                        <svg width={220} height={130} dangerouslySetInnerHTML={{ __html: chartSvg(chart, 220, 130, DEMO_PALETTE, '#1f2937', 'Inter, sans-serif') }} />
                      ) : (
                        <span className="muted">no chart</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="row">
            <button className="primary" onClick={onNext}>
              Continue to style →
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
