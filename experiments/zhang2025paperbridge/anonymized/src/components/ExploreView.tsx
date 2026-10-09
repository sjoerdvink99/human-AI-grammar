// Process 2: r5* + r2 → [human specify] r6_1 → [model_1 generate]~ r7* → [model_2 translate] r8*
//            → [tool_2 evaluate] r9* → [tool_2 select] r10* → [human select] r11
// Process 3 (refine loop on r11) is rendered below via RefineEditor.
import { api } from '../api.ts';
import { pushVersion, type AppState } from '../state.ts';
import { CONCEPT_TYPES, VECTOR_DIMENSIONS, type Idea, type IdeaScore, type IdeaVector } from '../../shared/types.ts';
import { Bar, Choice, Panel, Status, useTask } from './common.tsx';
import { RefineEditor, type FieldDef } from './RefineEditor.tsx';
import { SelectionSummary } from './SelectionSummary.tsx';

const IDEA_FIELDS: FieldDef[] = [
  { name: 'title', label: 'Title', kind: 'line' },
  { name: 'summary', label: 'Summary', kind: 'text' },
  { name: 'rationale', label: 'Rationale', kind: 'text' },
];

interface Props {
  state: AppState;
  patch: (p: Partial<AppState>) => void;
  onVisualize: () => void;
}

export function ExploreView({ state, patch, onVisualize }: Props) {
  const task = useTask();

  async function explore() {
    const { selections, brief, conceptType } = state;
    patch({ ideas: [], ideaVectors: [], ideaScores: [], shortlist: [] });
    const gen = await task.run('Generating ideas (model_1 generate)…', () =>
      api<{ ideas: Idea[] }>('ideas/generate', { selections, brief, conceptType }),
    );
    if (!gen) return;
    patch({ ideas: gen.ideas });
    const tr = await task.run('Rating ideas on attributes (model_2 translate)…', () =>
      api<{ vectors: IdeaVector[] }>('ideas/translate', { selections, conceptType, ideas: gen.ideas }),
    );
    if (!tr) return;
    patch({ ideas: gen.ideas, ideaVectors: tr.vectors });
    const ev = await task.run('Scoring and selecting a diverse shortlist (tool_2)…', () =>
      api<{ scores: IdeaScore[]; shortlist: string[] }>('ideas/evaluate', { vectors: tr.vectors }),
    );
    if (ev) patch({ ideas: gen.ideas, ideaVectors: tr.vectors, ideaScores: ev.scores, shortlist: ev.shortlist });
  }

  // [human select] r10* → r11
  function choose(idea: Idea) {
    patch({ idea: pushVersion(null, idea, 'model'), ideaVisual: {} });
  }

  const vectorOf = (id: string) => state.ideaVectors.find((v) => v.ideaId === id);
  const scoreOf = (id: string) => state.ideaScores.find((s) => s.ideaId === id);
  const shortlisted = state.shortlist.map((id) => state.ideas.find((i) => i.id === id)).filter(Boolean) as Idea[];
  const others = state.ideas.filter((i) => !state.shortlist.includes(i.id));

  const card = (idea: Idea, inShortlist: boolean) => {
    const v = vectorOf(idea.id);
    const s = scoreOf(idea.id);
    return (
      <article key={idea.id} className={`idea ${inShortlist ? 'short' : ''} ${state.idea?.versions[0].value.id === idea.id ? 'chosen' : ''}`}>
        <h4>{idea.title}</h4>
        <p>{idea.summary}</p>
        <p className="muted small">{idea.rationale}</p>
        {idea.sourceIds.length > 0 && (
          <p className="small">
            Sources: {idea.sourceIds.map((id) => state.selections.find((x) => x.sourceId === id)?.title ?? id).join(', ')}
          </p>
        )}
        {s && (
          <div className="scores">
            <Bar value={s.score} label="score" />
            <Bar value={s.diversity} label="diversity" />
          </div>
        )}
        {v && (
          <details>
            <summary className="small">Attributes (model_2)</summary>
            {VECTOR_DIMENSIONS.map((d, i) => (
              <Bar key={d} value={v.values[i]} label={d} />
            ))}
          </details>
        )}
        {inShortlist && (
          <button className="primary" onClick={() => choose(idea)}>Choose this idea</button>
        )}
      </article>
    );
  };

  return (
    <div>
      <h2>2 · Explore ideas</h2>
      <SelectionSummary state={state} />
      {state.selections.length === 0 ? (
        <p className="muted">Select sources in step 1 first.</p>
      ) : (
        <>
          <Panel title="Kind of concept" tag="r6 instruction">
            <Choice options={CONCEPT_TYPES} value={state.conceptType} onChange={(conceptType) => patch({ conceptType })} disabled={!!task.busy} />
            <div className="row">
              <button className="primary" disabled={!!task.busy} onClick={explore}>
                {state.ideas.length ? 'Generate new ideas' : 'Generate ideas'}
              </button>
            </div>
            <Status busy={task.busy} error={task.error} />
          </Panel>

          {shortlisted.length > 0 && (
            <Panel title="Diverse shortlist — pick one" tag="r10">
              <div className="ideas">{shortlisted.map((i) => card(i, true))}</div>
            </Panel>
          )}
          {state.ideas.length > 0 && (
            <details className="all-ideas" open={shortlisted.length === 0}>
              <summary>
                {shortlisted.length ? `Other generated ideas (${others.length})` : `Generated ideas (${state.ideas.length})`} <span className="tag">r7</span>
              </summary>
              <div className="ideas">{(shortlisted.length ? others : state.ideas).map((i) => card(i, false))}</div>
            </details>
          )}
        </>
      )}

      {state.idea && (
        <Panel title="Chosen idea — edit and refine" tag="r11 artifact">
          <RefineEditor kind="idea" value={state.idea} fields={IDEA_FIELDS} onChange={(idea) => patch({ idea })} />
          <div className="row end">
            <button className="primary" onClick={onVisualize}>Visualize this idea →</button>
          </div>
        </Panel>
      )}
    </div>
  );
}
