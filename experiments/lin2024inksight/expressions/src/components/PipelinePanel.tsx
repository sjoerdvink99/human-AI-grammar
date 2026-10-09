import type { ChartSpec, DataFact, DataSubset, FactType, Sketch, SketchType } from '../types';
import { ComparisonPanel } from './ComparisonPanel';
import { DocumentationEditor } from './DocumentationEditor';

/** working state of process 1 for the most recent sketch */
export interface CurrentRun {
  sketch: Sketch;
  sketchType: SketchType;
  subset: DataSubset;
  factTypes: FactType[];
  facts: DataFact[];
  drafts: string[];
  status: 'empty' | 'model' | 'done' | 'error';
  /** documentation_1 as generated */
  generated?: string;
  /** current text (documentation_2 after human modify) */
  documentation?: string;
  validated?: boolean;
  warning?: string;
  error?: string;
  cardId?: string;
}

interface Props {
  spec: ChartSpec;
  run: CurrentRun | null;
  onEdit: (text: string) => void;
  onRevert: () => void;
  onRegenerate: () => void;
  onDiscard: () => void;
}

const TYPE_HELP: Record<SketchType, string> = {
  point: 'a single mark (tap or dot)',
  region: 'an enclosed area (circle or lasso)',
  line: 'an open stroke (trend, underline)',
};

export function PipelinePanel({ spec, run, onEdit, onRevert, onRegenerate, onDiscard }: Props) {
  if (!run)
    return (
      <section className="panel empty-state">
        <h2>Document a finding</h2>
        <p>Sketch directly on the chart to mark what you noticed:</p>
        <ul>
          <li><b>Tap</b> a bar or point → facts about one value</li>
          <li><b>Circle</b> a group of marks → aggregates, extremes, outliers</li>
          <li><b>Draw a line</b> along a stretch → trend and change</li>
        </ul>
        <p className="muted">The system derives data facts, drafts sentences and writes documentation you can edit.</p>
      </section>
    );

  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Current sketch</h2>
        <button className="ghost" onClick={onDiscard} title="Close this result (the card stays in the list)">
          ✕
        </button>
      </div>

      <details className="trace" open={run.status !== 'done'}>
        <summary>
          How this was derived — <span className="badge">{run.sketchType}</span> · {run.subset.rows.length} data item
          {run.subset.rows.length === 1 ? '' : 's'} · {run.facts.length} facts
        </summary>
        <dl>
          <dt>Sketch type</dt>
          <dd>
            <span className="badge">{run.sketchType}</span> {TYPE_HELP[run.sketchType]}
          </dd>
          <dt>Data subset</dt>
          <dd>
            {run.subset.rows.length === 0 ? (
              <i>no marks under the sketch</i>
            ) : (
              <table className="subset">
                <thead>
                  <tr>
                    {Object.keys(run.subset.rows[0]).map((k) => (
                      <th key={k}>{k}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {run.subset.rows.slice(0, 8).map((r, i) => (
                    <tr key={i}>
                      {Object.values(r).map((v, j) => (
                        <td key={j}>{String(v)}</td>
                      ))}
                    </tr>
                  ))}
                  {run.subset.rows.length > 8 && (
                    <tr>
                      <td colSpan={99} className="muted">
                        … {run.subset.rows.length - 8} more
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            )}
          </dd>
          <dt>Fact types</dt>
          <dd>
            {run.factTypes.map((t) => (
              <span key={t} className="chip">
                {t}
              </span>
            ))}
          </dd>
          <dt>Draft texts</dt>
          <dd>
            <ol className="drafts">
              {run.drafts.map((d, i) => (
                <li key={i}>{d}</li>
              ))}
            </ol>
          </dd>
        </dl>
      </details>

      {run.status === 'empty' && (
        <p className="warn">The sketch does not cover any marks. Try drawing over or around bars/points.</p>
      )}
      {run.status === 'model' && (
        <div className="loading">
          <span className="spinner" /> Writing documentation from {run.drafts.length} draft sentence
          {run.drafts.length === 1 ? '' : 's'}…
        </div>
      )}
      {run.status === 'error' && (
        <div className="warn">
          {run.error} <button onClick={onRegenerate}>Retry</button>
        </div>
      )}
      {run.status === 'done' && run.documentation !== undefined && (
        <>
          <DocumentationEditor
            generated={run.generated ?? ''}
            text={run.documentation}
            validated={!!run.validated}
            warning={run.warning}
            onChange={onEdit}
            onRevert={onRevert}
            onRegenerate={onRegenerate}
          />
          {run.cardId && <ComparisonPanel spec={spec} subset={run.subset} cardId={run.cardId} key={run.cardId} />}
        </>
      )}
    </section>
  );
}
