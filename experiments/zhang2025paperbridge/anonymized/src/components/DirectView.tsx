// Process 4: r5* + r2 → [human specify] r6_2 → [human assign] r13 → [model_1 generate]~ r14
// Process 5 (refine loop on r14) is rendered below via RefineEditor.
import { api } from '../api.ts';
import { pushVersion, type AppState } from '../state.ts';
import { CONCEPT_TYPES, type Attributes, type Concept } from '../../shared/types.ts';
import { Choice, Panel, Status, useTask } from './common.tsx';
import { RefineEditor, type FieldDef } from './RefineEditor.tsx';
import { SelectionSummary } from './SelectionSummary.tsx';

const CONCEPT_FIELDS: FieldDef[] = [
  { name: 'title', label: 'Title', kind: 'line' },
  { name: 'tagline', label: 'Tagline', kind: 'line' },
  { name: 'description', label: 'Description', kind: 'text' },
  { name: 'audience', label: 'Audience', kind: 'line' },
  { name: 'tone', label: 'Tone', kind: 'line' },
  { name: 'keyElements', label: 'Key elements (one per line)', kind: 'list' },
];

const ATTRIBUTE_FIELDS: { name: keyof Attributes; label: string; placeholder: string }[] = [
  { name: 'audience', label: 'Audience', placeholder: 'e.g. first-year students living in dorms' },
  { name: 'tone', label: 'Tone', placeholder: 'e.g. witty, hands-on' },
  { name: 'keyMessage', label: 'Key message', placeholder: 'e.g. fixing is a skill worth showing off' },
  { name: 'mustInclude', label: 'Must include', placeholder: 'e.g. a monthly event on campus' },
];

interface Props {
  state: AppState;
  patch: (p: Partial<AppState>) => void;
  onVisualize: () => void;
}

export function DirectView({ state, patch, onVisualize }: Props) {
  const task = useTask();

  async function generate() {
    const out = await task.run('Developing concept (model_1 generate)…', () =>
      api<{ concept: Concept }>('concept', {
        selections: state.selections,
        brief: state.brief,
        conceptType: state.conceptType,
        attributes: state.attributes,
      }),
    );
    if (out) patch({ concept: pushVersion(null, out.concept, 'model'), conceptVisual: {}, copy: undefined, copyVisual: undefined });
  }

  return (
    <div>
      <h2>3 · Direct a concept</h2>
      <SelectionSummary state={state} />
      {state.selections.length === 0 ? (
        <p className="muted">Select sources in step 1 first.</p>
      ) : (
        <>
          <Panel title="Kind of concept" tag="r6 instruction">
            <Choice options={CONCEPT_TYPES} value={state.conceptType} onChange={(conceptType) => patch({ conceptType })} disabled={!!task.busy} />
          </Panel>
          <Panel title="Attributes you assign" tag="r13 label">
            <div className="form-grid two">
              {ATTRIBUTE_FIELDS.map((f) => (
                <label key={f.name}>
                  {f.label}
                  <input
                    value={state.attributes[f.name]}
                    placeholder={f.placeholder}
                    onChange={(e) => patch({ attributes: { ...state.attributes, [f.name]: e.target.value } })}
                  />
                </label>
              ))}
            </div>
            <div className="row">
              <button className="primary" disabled={!!task.busy} onClick={generate}>
                {state.concept ? 'Generate a new concept' : 'Generate concept'}
              </button>
            </div>
            <Status busy={task.busy} error={task.error} />
          </Panel>
        </>
      )}

      {state.concept && (
        <Panel title="Concept — edit and refine" tag="r14 artifact">
          <RefineEditor kind="concept" value={state.concept} fields={CONCEPT_FIELDS} onChange={(concept) => patch({ concept })} />
          <div className="row end">
            <button className="primary" onClick={onVisualize}>Visualize this concept →</button>
          </div>
        </Panel>
      )}
    </div>
  );
}
