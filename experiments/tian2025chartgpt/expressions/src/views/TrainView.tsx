// Process 6: dataset + answer templates + pretrained weights -> subtask answers -> supervised examples
// -> training examples -> trained weights (used by model_1 in Explore).
import { useEffect, useState } from 'react';
import type { SupervisedExample, Triplet } from '../../shared/types.ts';
import { describeStep } from '../../shared/steps.ts';
import { getJson, postJson } from '../api.ts';

interface Info {
  answerTemplates: unknown;
  weights: { version: number; baseModel: string; trainedAt: string | null; examples: number; vocabulary: number };
  models: Record<string, string>;
}
interface TrainResult {
  subtaskAnswers: { tripletId: string; ok: boolean; error?: string }[];
  supervisedCount: number;
  trainingExamples: SupervisedExample[];
  trainingCount: number;
  weights: { version: number; trainedAt: string; examples: number; vocabulary: number; topIdf: [string, number][] };
}

export function TrainView({ active }: { active: boolean }) {
  const [info, setInfo] = useState<Info | null>(null);
  const [dataset, setDataset] = useState<{ dataset: Triplet[]; curated: boolean } | null>(null);
  const [result, setResult] = useState<TrainResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = () => {
    getJson<Info>('/api/train/info').then(setInfo);
    getJson<{ dataset: Triplet[]; curated: boolean }>('/api/dataset').then(setDataset);
  };
  useEffect(() => {
    if (active) refresh();
  }, [active]);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      setResult(await postJson<TrainResult>('/api/train', {}));
      refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const failed = result?.subtaskAnswers.filter((a) => !a.ok) ?? [];
  const maxIdf = result?.weights.topIdf[0]?.[1] ?? 1;

  return (
    <main className="train">
      <section className="card">
        <h3>Inputs</h3>
        <p>
          <strong>Dataset:</strong> {dataset ? `${dataset.dataset.length} triplets` : '…'}{' '}
          {dataset && !dataset.curated && <span className="muted">(seed: raw nvBench sample — curate a dataset to replace it)</span>}
        </p>
        <p>
          <strong>Current weights:</strong>{' '}
          {info ? (
            info.weights.version === 0 ? (
              <span className="warn">pretrained only (model_1 = {info.weights.baseModel}, zero-shot)</span>
            ) : (
              `v${info.weights.version}, ${info.weights.examples} examples, ${info.weights.vocabulary} terms, trained ${new Date(info.weights.trainedAt!).toLocaleString()}`
            )
          ) : (
            '…'
          )}
        </p>
        <p className="muted small">
          Fine-tuning is not available through the local model provider, so training fits retrieval weights (TF-IDF) over the supervised step examples; model_1 then
          receives the nearest examples for each step as in-context demonstrations.
        </p>
        <details>
          <summary>Answer templates</summary>
          <pre className="code">{info && JSON.stringify(info.answerTemplates, null, 2)}</pre>
        </details>
        <button className="primary" disabled={busy} onClick={run}>
          {busy ? 'Training…' : 'Extract answers & train'}
        </button>
        {error && <div className="error">{error}</div>}
      </section>

      {result && (
        <>
          <section className="card">
            <h3>Pipeline</h3>
            <ol>
              <li>
                Extracted subtask answers for {result.subtaskAnswers.length - failed.length}/{result.subtaskAnswers.length} triplets
                {failed.length > 0 && (
                  <ul className="small error">
                    {failed.map((f) => (
                      <li key={f.tripletId}>
                        {f.tripletId}: {f.error}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
              <li>Composed {result.supervisedCount} supervised step examples</li>
              <li>Selected {result.trainingCount} training examples (deduplicated)</li>
              <li>
                Trained weights v{result.weights.version}: {result.weights.examples} examples, {result.weights.vocabulary} terms
              </li>
            </ol>
            <div className="label">Most distinctive terms (IDF weight)</div>
            <div className="idf">
              {result.weights.topIdf.map(([w, v]) => (
                <div key={w} className="idf-row">
                  <span>{w}</span>
                  <div className="bar" style={{ width: `${(v / maxIdf) * 100}%` }} />
                  <span className="small muted">{v.toFixed(2)}</span>
                </div>
              ))}
            </div>
          </section>
          <section className="card">
            <h3>Training examples (first {result.trainingExamples.length})</h3>
            <table className="data">
              <thead>
                <tr>
                  <th>utterance</th>
                  <th>step</th>
                  <th>answer</th>
                </tr>
              </thead>
              <tbody>
                {result.trainingExamples.map((e) => (
                  <tr key={e.id}>
                    <td>{e.utterance}</td>
                    <td>{e.step}</td>
                    <td>{describeStep(e.answer)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}
    </main>
  );
}
