// Process 6: prepare stepwise supervision and fine-tune model_1 (tool_1 extract / compose / select, model_1 train).
import { useEffect, useState } from 'react';
import { SUBTASKS, formatAnswer } from '../../shared/subtasks.ts';
import type { StepAnswers, SupervisedExample, Triplet } from '../../shared/types.ts';
import { getJSON, postJSON } from '../api.ts';
import { Stage } from './DatasetBuilder.tsx';

interface WeightsSummary {
  baseModel: string;
  trainedAt: string | null;
  stats: { trainExamples: number; heldOut: number; epochs: number };
  exemplarCount: number;
  vocabSize: number;
  topTerms: [string, number][];
}
interface SubtaskAnswers {
  tripletId: string;
  utterance: string;
  answers: StepAnswers;
}

export function TrainingPanel({ dataset, onTrained }: { dataset: Triplet[] | null; onTrained: (w: WeightsSummary) => void }) {
  const [templates, setTemplates] = useState<{ id: string; label: string; template: string }[]>([]); // answer_templates_1
  const [subtaskAnswers, setSubtaskAnswers] = useState<SubtaskAnswers[] | null>(null); // subtask_answers_1
  const [examples, setExamples] = useState<SupervisedExample[] | null>(null); // supervised_examples_1
  const [split, setSplit] = useState<{ training: SupervisedExample[]; heldOut: number } | null>(null); // training_examples_1
  const [weights, setWeights] = useState<WeightsSummary | null>(null); // trained_weights_1
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState(0);

  useEffect(() => {
    getJSON<{ templates: typeof templates }>('/api/training/templates').then((r) => setTemplates(r.templates));
  }, []);
  useEffect(() => {
    setSubtaskAnswers(null);
    setExamples(null);
    setSplit(null);
    setWeights(null);
  }, [dataset]);

  const step = async (f: () => Promise<void>) => {
    setError(null);
    try {
      await f();
    } catch (e: any) {
      setError(e.message);
    }
  };

  if (!dataset) return <div className="muted">Construct a dataset above first (or reload: an earlier saved dataset is loaded automatically).</div>;

  return (
    <div className="wizard">
      <Stage n={6} title="Parse chart configurations into subtask answers" actor="tool_1 extract" done={!!subtaskAnswers}>
        <details>
          <summary className="muted small">Answer templates for the six subtasks</summary>
          <pre className="templates">{templates.map((t) => `${t.label}\n  ${t.template}`).join('\n')}</pre>
        </details>
        <button className="primary" onClick={() => step(async () => setSubtaskAnswers((await postJSON<{ subtaskAnswers: SubtaskAnswers[] }>('/api/training/extract', {})).subtaskAnswers))}>
          Extract answers from {dataset.length} triplets
        </button>
        {subtaskAnswers && (
          <div className="scroll">
            <table className="compare">
              <thead>
                <tr>
                  <th>Utterance</th>
                  {SUBTASKS.map((s) => (
                    <th key={s.id}>{s.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {subtaskAnswers.map((sa) => (
                  <tr key={sa.tripletId}>
                    <td>{sa.utterance}</td>
                    {SUBTASKS.map((s) => (
                      <td key={s.id} className="small">
                        {formatAnswer(s.id, sa.answers[s.id])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Stage>

      {subtaskAnswers && (
        <Stage n={7} title="Format sequential training examples" actor="tool_1 compose" done={!!examples}>
          <button className="primary" onClick={() => step(async () => setExamples((await postJSON<{ examples: SupervisedExample[] }>('/api/training/compose', { subtaskAnswers })).examples))}>
            Compose supervised examples
          </button>
          {examples && (
            <>
              <div className="row">
                <span className="muted small">{examples.length} examples (one per triplet × subtask). Preview</span>
                <input type="number" min={0} max={examples.length - 1} value={preview} onChange={(e) => setPreview(Math.max(0, Math.min(examples.length - 1, Number(e.target.value))))} />
              </div>
              <pre className="templates">
                {JSON.stringify({ ...examples[preview], tableContext: `<${examples[preview].tableContext.tableName}: ${examples[preview].tableContext.columns.length} columns>` }, null, 2)}
              </pre>
            </>
          )}
        </Stage>
      )}

      {examples && (
        <Stage n={8} title="Select the training subset and fine-tune model_1" actor="tool_1 select → model_1 train" done={!!weights}>
          <button className="secondary" onClick={() => step(async () => setSplit(await postJSON('/api/training/select', { examples })))}>
            Split train / held-out (80 / 20)
          </button>
          {split && (
            <>
              <span className="muted small">
                {' '}
                {split.training.length} training examples, {split.heldOut} held out
              </span>
              <div>
                <button
                  className="primary"
                  onClick={() =>
                    step(async () => {
                      const w = await postJSON<WeightsSummary>('/api/training/train', split);
                      setWeights(w);
                      onTrained(w);
                    })
                  }
                >
                  Train model_1
                </button>
              </div>
            </>
          )}
          {weights && (
            <div className="success">
              Trained weights active for chart generation: {weights.exemplarCount} exemplars, {weights.vocabSize} weighted terms, base {weights.baseModel}. Top terms:{' '}
              {weights.topTerms.map(([t, w]) => `${t} (${w.toFixed(2)})`).join(', ')}
            </div>
          )}
        </Stage>
      )}
      {error && <div className="error">{error}</div>}
    </div>
  );
}
