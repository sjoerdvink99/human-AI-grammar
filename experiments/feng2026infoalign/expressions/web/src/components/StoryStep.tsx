import { post } from '../api';
import type { Action, AppState } from '../state';
import { useTask } from '../useTask';
import type { InsightLabel, StoryLinks, StoryPiece, StoryUnit } from '../../../shared/types';
import { StoryGraph } from './StoryGraph';
import { Status } from './Status';

const SAMPLE_TEXT = `Global renewable electricity capacity grew by 50% in 2023, reaching about 510 gigawatts of new additions, the fastest growth in two decades. Solar PV accounted for three-quarters of the additions worldwide.
China alone commissioned as much solar PV in 2023 as the entire world did in 2022, while Europe, the United States and Brazil also hit all-time highs.
Despite the boom, the investment gap remains: developing economies outside China received only 15% of clean energy investment, even though they are home to two-thirds of the world's population.
Analysts expect renewables to overtake coal as the largest source of electricity by 2025, with wind and solar together producing 25% of global power by 2028, up from 13% in 2023.`;

interface Props {
  state: AppState;
  dispatch: (a: Action) => void;
  onNext: () => void;
}

/** Process 1: source_text + story_goal -> [model_1 extract] x2 -> [human modify] */
export function StoryStep({ state, dispatch, onNext }: Props) {
  const task = useTask();

  const extract = () =>
    task.run('Extracting story pieces and links…', async () => {
      // [model_1 extract] -> story_pieces_1* + story_links_1
      const story = await post<{ story_pieces: StoryPiece[]; story_links: StoryLinks }>('extract-story', {
        source_text: state.source_text,
        story_goal: state.story_goal,
      });
      dispatch({ type: 'set', patch: { ...story, story_units: [], insight_labels: [] } });
      // [model_1 extract] -> story_units_1* + insight_labels_1*
      await extractUnitsFrom(story.story_pieces, story.story_links);
    });

  async function extractUnitsFrom(story_pieces: StoryPiece[], story_links: StoryLinks) {
    const units = await post<{ story_units: StoryUnit[]; insight_labels: InsightLabel[] }>('extract-units', {
      story_pieces,
      story_links,
    });
    dispatch({ type: 'set', patch: { ...units, storyRev: state.storyRev + 1 } });
  }

  const hasStory = state.story_pieces.length > 0;
  return (
    <div className="step">
      <section className="panel">
        <h2>1 · Source and goal</h2>
        <label>
          Source text <span className="muted">(article, report, notes)</span>
          <textarea
            rows={9}
            value={state.source_text}
            onChange={(e) => dispatch({ type: 'set', patch: { source_text: e.target.value } })}
            placeholder="Paste the text you want to turn into an infographic…"
          />
        </label>
        <label>
          Story goal <span className="muted">(what should readers take away?)</span>
          <input
            value={state.story_goal}
            onChange={(e) => dispatch({ type: 'set', patch: { story_goal: e.target.value } })}
            placeholder="e.g. Show how fast renewables are growing and who is left behind"
          />
        </label>
        <div className="row">
          <button
            className="primary"
            disabled={!!task.busy || !state.source_text.trim() || !state.story_goal.trim()}
            onClick={extract}
          >
            {hasStory ? 'Re-extract story' : 'Extract story'}
          </button>
          {!state.source_text && (
            <button
              onClick={() =>
                dispatch({
                  type: 'set',
                  patch: { source_text: SAMPLE_TEXT, story_goal: 'Show how fast renewables are growing and who is left behind' },
                })
              }
            >
              Use sample text
            </button>
          )}
          <Status busy={task.busy} error={task.error} />
        </div>
      </section>

      {hasStory && (
        <section className="panel">
          <div className="row spread">
            <h2>Story structure</h2>
            <span className="muted">Edit text inline; delete what does not serve the story.</span>
          </div>
          <div className="story-grid">
            <div>
              {state.story_pieces.map((p) => (
                <div key={p.id} className="piece">
                  <div className="row">
                    <span className="badge">{p.id}</span>
                    <input
                      className="piece-title"
                      value={p.title}
                      onChange={(e) => dispatch({ type: 'editPiece', id: p.id, patch: { title: e.target.value } })}
                    />
                    <button className="icon-btn" title="Delete piece" onClick={() => dispatch({ type: 'deletePiece', id: p.id })}>
                      ✕
                    </button>
                  </div>
                  <textarea
                    rows={2}
                    value={p.text}
                    onChange={(e) => dispatch({ type: 'editPiece', id: p.id, patch: { text: e.target.value } })}
                  />
                  <div className="units">
                    {state.story_units
                      .filter((u) => u.pieceId === p.id)
                      .map((u) => {
                        const label = state.insight_labels.find((l) => l.unitId === u.id)?.label ?? 'other';
                        return (
                          <div key={u.id} className="unit">
                            <span className={`label label-${label}`} title="insight label">
                              {label}
                            </span>
                            <input value={u.text} onChange={(e) => dispatch({ type: 'editUnit', id: u.id, text: e.target.value })} />
                            <button className="icon-btn" title="Delete unit" onClick={() => dispatch({ type: 'deleteUnit', id: u.id })}>
                              ✕
                            </button>
                          </div>
                        );
                      })}
                  </div>
                </div>
              ))}
              {state.story_units.length === 0 && !task.busy && (
                <button onClick={() => task.run('Extracting story units…', () => extractUnitsFrom(state.story_pieces, state.story_links))}>
                  Extract story units
                </button>
              )}
            </div>
            <div>
              <h3>Story links</h3>
              <StoryGraph pieces={state.story_pieces} links={state.story_links} />
            </div>
          </div>
          <div className="row">
            <button className="primary" disabled={state.story_units.length === 0} onClick={onNext}>
              Continue to visuals →
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
