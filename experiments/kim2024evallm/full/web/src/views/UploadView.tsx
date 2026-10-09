import { useState } from 'react';
import { useApp } from '../App';
import { api } from '../api';
import { FileButton } from '../components/common';
import { RunResults } from '../components/Results';

/** Process 15: Evaluate externally generated outputs. */
export function UploadView() {
  const { ws, editable, flush, refresh, setError } = useApp();
  const uploads = ws.runs.filter((r) => r.source === 'upload');
  const [viewId, setViewId] = useState<string | null>(null);
  const current = uploads.find((r) => r.id === viewId) ?? uploads[uploads.length - 1];

  return (
    <div className="page">
      <section className="card">
        <h3>Evaluate outputs from external models</h3>
        <p className="small muted">
          Upload a .csv or .json file with columns <code>input</code>, <code>output_a</code>, <code>output_b</code>. The evaluator (
          {editable.evaluationSettings.evaluatorModel}, {editable.evaluationSettings.trials} trial(s)) compares them on your {editable.criteria.length}{' '}
          criteria.
        </p>
        <FileButton
          label="Upload paired outputs"
          accept=".csv,.json"
          onFile={async (f) => {
            try {
              await flush();
              const run = await api.uploadOutputs(f.name, await f.text());
              setViewId(run.id);
              await refresh();
            } catch (e) {
              setError((e as Error).message);
            }
          }}
        />
      </section>
      {uploads.length > 1 && (
        <div className="rounds">
          <span className="small muted">Uploads:</span>
          {uploads.map((r, i) => (
            <button key={r.id} className={`chip${r.id === current?.id ? ' active' : ''}`} onClick={() => setViewId(r.id)}>
              {i + 1} · {r.inputs.length} pairs
            </button>
          ))}
        </div>
      )}
      {current && <RunResults key={current.id} run={current} labels={{ A: 'Model A', B: 'Model B' }} />}
    </div>
  );
}
