// Process 3: human_2 select step -> human_2 modify answer -> (server) extract prefix, model_1 expand rest, compose.
import { useState } from 'react';
import type { Mark, Path, Spec, StepAnswer, StepAnswers, TableContext } from '../../shared/types.ts';
import { MARKS, STEP_LABELS, STEP_NAMES } from '../../shared/types.ts';
import { describeStep, validateStep } from '../../shared/steps.ts';
import { streamEvents } from '../api.ts';

const MARK_LABEL: Record<Mark, string> = { bar: 'Bar', line: 'Line', point: 'Scatter', area: 'Area', arc: 'Pie', rect: 'Heatmap', tick: 'Strip' };

export function StepsPanel(props: {
  stepAnswers: StepAnswers | null;
  configured?: boolean;
  tableContext: TableContext;
  tableName: string;
  utterance: string;
  onRegenerated: (stepAnswers: StepAnswers, spec: Spec, editedStep: number) => void;
}) {
  const { stepAnswers, tableContext } = props;
  const [stepSelection, setStepSelection] = useState<number | null>(null);
  const [draft, setDraft] = useState<StepAnswer | null>(null);
  const [jsonText, setJsonText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [partial, setPartial] = useState<Path | null>(null);

  if (!stepAnswers) {
    return (
      <div className="card">
        <strong>Steps</strong>
        <div className="muted small">This version was configured by hand; its steps are those of the version it came from.</div>
      </div>
    );
  }

  function select(i: number) {
    if (busy) return;
    setStepSelection(i);
    setDraft(stepAnswers![i]);
    const { step: _s, ...rest } = stepAnswers![i] as any;
    setJsonText(JSON.stringify(rest, null, 2));
    setError(null);
  }

  async function applyEdit() {
    if (stepSelection === null || !draft) return;
    let edited: StepAnswer;
    try {
      const raw = draft.step === 'columns' || draft.step === 'mark' ? draft : { ...JSON.parse(jsonText), step: draft.step };
      edited = validateStep(draft.step, raw, tableContext, stepAnswers!.slice(0, stepSelection));
    } catch (e) {
      setError((e as Error).message);
      return;
    }
    // step_answers_2: the selected path with the edited answer
    const stepAnswers2 = [...stepAnswers!.slice(0, stepSelection), edited, ...stepAnswers!.slice(stepSelection + 1)];
    setBusy(true);
    setError(null);
    setPartial({ steps: stepAnswers2.slice(0, stepSelection + 1), score: 0 });
    try {
      await streamEvents(
        '/api/regenerate',
        { tableName: props.tableName, utterance: props.utterance, stepAnswers: stepAnswers2, stepSelection },
        (e) => {
          if (e.type === 'regenerated') setPartial(e.path);
          if (e.type === 'done' && e.stepAnswers && e.specification) props.onRegenerated(e.stepAnswers, e.specification, stepSelection);
          if (e.type === 'error') setError(e.message);
        },
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      setPartial(null);
    }
  }

  const shown = busy && partial ? partial.steps : stepAnswers;

  return (
    <div className="card steps">
      <div className="row between">
        <strong>Steps</strong>
        <span className="muted small">click a step to change it; later steps are regenerated</span>
      </div>
      {props.configured && (
        <div className="warn small">This version was changed in the configuration panel; the steps are those of the version it was configured from.</div>
      )}
      <ol className="step-list">
        {STEP_NAMES.map((name, i) => {
          const s = shown[i];
          const pending = busy && !s;
          return (
            <li key={name} className={stepSelection === i ? 'step selected' : 'step'} onClick={() => select(i)}>
              <div className="small strong">{STEP_LABELS[name]}</div>
              <div className={pending ? 'muted' : ''}>{pending ? 'regenerating…' : s ? describeStep(s) : '—'}</div>
              {stepSelection === i && draft && !busy && (
                <div className="editor" onClick={(e) => e.stopPropagation()}>
                  {draft.step === 'columns' ? (
                    <div className="checks">
                      {tableContext.columns.map((c) => (
                        <label key={c.name}>
                          <input
                            type="checkbox"
                            checked={draft.columns.includes(c.name)}
                            onChange={(e) =>
                              setDraft({
                                step: 'columns',
                                columns: e.target.checked ? [...draft.columns, c.name] : draft.columns.filter((x) => x !== c.name),
                              })
                            }
                          />
                          {c.name}
                        </label>
                      ))}
                    </div>
                  ) : draft.step === 'mark' ? (
                    <div className="segmented">
                      {MARKS.map((m) => (
                        <button key={m} className={draft.mark === m ? 'active' : ''} onClick={() => setDraft({ step: 'mark', mark: m })}>
                          {MARK_LABEL[m]}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <textarea className="code" rows={Math.min(12, jsonText.split('\n').length + 1)} value={jsonText} onChange={(e) => setJsonText(e.target.value)} />
                  )}
                  {error && <div className="error small">{error}</div>}
                  <div className="row">
                    <button className="primary" onClick={applyEdit}>
                      {i < STEP_NAMES.length - 1 ? 'Apply & regenerate later steps' : 'Apply'}
                    </button>
                    <button className="ghost" onClick={() => setStepSelection(null)}>
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {busy && <div className="muted small">model_1 is regenerating the remaining steps…</div>}
      {!busy && error && stepSelection === null && <div className="error small">{error}</div>}
    </div>
  );
}
