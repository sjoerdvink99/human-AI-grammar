import { useEffect } from 'react';
import type { Action, AppState } from '../state';
import { evaluateLayouts, generateBlueprints, type LayoutContent } from '../../../shared/layout';
import type { Blueprint } from '../../../shared/types';
import { composeInfographic } from '../../../shared/compose';

interface Props {
  state: AppState;
  dispatch: (a: Action) => void;
  onNext: () => void;
}

export function layoutContent(s: AppState): LayoutContent | null {
  if (!s.style) return null;
  return {
    story_pieces: s.story_pieces,
    story_links: s.story_links,
    story_units: s.story_units,
    insight_labels: s.insight_labels,
    highlights: s.highlights,
    charts: s.charts,
    icons: s.icons,
    style: s.style,
  };
}

/** Process 5: [tool_1 evaluate] -> layout_rankings, [tool_2 generate] -> layout_blueprints*, [human select] */
export function LayoutStep({ state, dispatch, onNext }: Props) {
  const content = layoutContent(state);

  const rank = () => {
    if (!content) return;
    const layout_rankings = evaluateLayouts(content); // tool_1 evaluate
    const layout_blueprints = generateBlueprints(content, layout_rankings); // tool_2 generate
    dispatch({ type: 'set', patch: { layout_rankings, layout_blueprints } });
  };

  const select = (bp: Blueprint) => {
    // human select -> layout_blueprint_1, then process 6 starts: [tool_3 compose]
    dispatch({ type: 'set', patch: { layout_blueprint: bp, infographic: content ? composeInfographic(bp, content) : null } });
    onNext();
  };

  // The tool steps are deterministic, so they run as soon as the step opens.
  useEffect(() => {
    if (content && state.layout_rankings.length === 0) rank();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!content) return <section className="panel">Generate a style first (step 3).</section>;

  return (
    <div className="step">
      <section className="panel">
        <div className="row spread">
          <h2>4 · Layout</h2>
          <button className="primary" onClick={rank}>
            {state.layout_rankings.length ? 'Re-rank layouts' : 'Rank layouts'}
          </button>
        </div>
        <p className="muted">Layout templates are scored against the story structure and content, then the best ones are laid out as blueprints. Click a blueprint to compose it.</p>
        <div className="blueprints">
          {state.layout_blueprints.map((bp) => {
            const r = state.layout_rankings.find((x) => x.templateId === bp.templateId);
            const selected = state.layout_blueprint?.templateId === bp.templateId;
            return (
              <button key={bp.templateId} className={`blueprint ${selected ? 'selected' : ''}`} onClick={() => select(bp)}>
                <BlueprintThumb bp={bp} state={state} />
                <div className="bp-meta">
                  <strong>{bp.templateName}</strong>
                  <span className="score">score {r?.score.toFixed(2)}</span>
                </div>
                <ul>
                  {r?.reasons.map((x, i) => (
                    <li key={i}>{x}</li>
                  ))}
                </ul>
              </button>
            );
          })}
        </div>
        {state.layout_rankings.length > state.layout_blueprints.length && (
          <details>
            <summary>All template scores</summary>
            <table>
              <tbody>
                {state.layout_rankings.map((r) => (
                  <tr key={r.templateId}>
                    <td>{r.templateName}</td>
                    <td>
                      <div className="bar" style={{ width: `${r.score * 160}px` }} />
                    </td>
                    <td>{r.score.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        )}
      </section>
    </div>
  );
}

function BlueprintThumb({ bp, state }: { bp: Blueprint; state: AppState }) {
  const palette = state.style?.palette ?? ['#999'];
  return (
    <svg viewBox={`0 0 ${bp.width} ${bp.height}`} className="thumb" preserveAspectRatio="xMidYMin meet">
      <rect width={bp.width} height={bp.height} fill="#fff" />
      {bp.regions.map((r) => {
        if (r.kind === 'connector') return <line key={r.id} x1={r.x} y1={r.y} x2={r.x2} y2={r.y2} stroke="#94a3b8" strokeWidth={4} strokeDasharray="10 8" />;
        const fill = r.kind === 'title' ? '#334155' : r.kind === 'piece' ? palette[0] : palette[(state.story_units.findIndex((u) => u.id === r.unitId) + 5) % palette.length];
        return (
          <g key={r.id}>
            <rect x={r.x} y={r.y} width={r.w} height={r.h} rx={8} fill={fill} fillOpacity={r.kind === 'unit' ? 0.35 : 0.85} />
            {r.kind === 'unit' && (
              <text x={r.x + 12} y={r.y + 34} fontSize={28} fill="#1f2937">
                {r.unitId}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
