// Process 2: (r5 referenceImage + r6 referencePrompt) -> [human specify] -> (+ r7 strength)
//            -> [model generate]~ -> (r8 result)
import { useState } from 'react';
import type { ImageArtifact } from '../../shared/types';
import { api, svgUrl } from '../api';
import { Busy, ErrorBox } from '../components/Busy';
import { useRun } from '../useRun';

interface Props {
  reference: ImageArtifact | null;
  setReference: (img: ImageArtifact | null) => void;
  result: ImageArtifact | null;
  onResult: (img: ImageArtifact) => void;
  onEdit: () => void;
}

export function ReferenceView({ reference, setReference, result, onResult, onEdit }: Props) {
  const [prompt, setPrompt] = useState(''); // r6
  const [strength, setStrength] = useState(0.5); // r7
  const { busy, error, run, cancel, setError } = useRun();

  async function upload(file: File) {
    try {
      const { image } = await api.importSvg(await file.text(), file.name.replace(/\.svg$/i, ''));
      setReference(image);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const generate = () =>
    run(async (signal) => {
      const out = await api.reference({ reference: reference!, prompt, strength }, signal);
      onResult(out.result);
    });

  return (
    <div className="split">
      <section className="panel controls">
        <h2>1 · Reference image</h2>
        {reference ? (
          <div className="ref">
            <img src={svgUrl(reference.svg)} alt={reference.title} />
            <div className="actions">
              <span className="muted">{reference.title}</span>
              <button className="link" onClick={() => setReference(null)}>Remove</button>
            </div>
          </div>
        ) : (
          <p className="muted">Choose an image in Generate, or upload an SVG.</p>
        )}
        <label className="upload">
          Upload SVG…
          <input type="file" accept=".svg,image/svg+xml" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
        </label>

        <h2>2 · Prompt</h2>
        <div className="field">
          <textarea rows={3} value={prompt} placeholder="e.g. the same scene in winter, with snow" onChange={(e) => setPrompt(e.target.value)} />
        </div>
        <div className="field">
          <label>
            Strength: <b>{strength.toFixed(2)}</b>
          </label>
          <input type="range" min={0} max={1} step={0.05} value={strength} onChange={(e) => setStrength(Number(e.target.value))} />
          <div className="scale"><span>close to reference</span><span>free</span></div>
        </div>
        <button className="primary" disabled={busy || !reference || !prompt.trim()} onClick={generate}>
          {result ? 'Generate again' : 'Generate'}
        </button>
        {busy && <Busy label="Generating from reference" onCancel={cancel} />}
        <ErrorBox error={error} />
      </section>

      <section className="panel main">
        <h2>Result</h2>
        {result ? (
          <>
            <div className="compare">
              {reference && (
                <figure>
                  <img src={svgUrl(reference.svg)} alt="reference" />
                  <figcaption>Reference</figcaption>
                </figure>
              )}
              <figure>
                <img src={svgUrl(result.svg)} alt={result.title} />
                <figcaption>{result.title}</figcaption>
              </figure>
            </div>
            <div className="actions">
              <button className="primary" onClick={onEdit}>Edit a region →</button>
            </div>
          </>
        ) : (
          <p className="muted">The generated image appears here.</p>
        )}
      </section>
    </div>
  );
}
