import { useEffect, useState } from 'react';
import type { Artwork } from '../../../shared/types';
import { api, useArtwork } from '../api';
import { StyleSelector } from './StyleSelector';
import { RecordingRequestForm } from './RecordingRequestForm';
import { UseRecordingPanel } from './UseRecordingPanel';

const BUSY_LABEL: Record<NonNullable<Artwork['busy']>, string> = {
  generate: 'The model is looking at the artwork and writing descriptions…',
  transcribe: 'Transcribing the recording…',
  modify: 'The model is revising the descriptions with the recording…',
};

export function Workspace({ id }: { id: string }) {
  const { artwork: a, setArtwork, loadError } = useArtwork(id);
  const [prompt, setPrompt] = useState<string | null>(null);
  const [viewIndex, setViewIndex] = useState<number | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (a && prompt === null) setPrompt(a.artwork_prompt);
  }, [a, prompt]);
  // Always jump to the newest version when one arrives.
  const versionCount = a?.versions.length ?? 0;
  useEffect(() => setViewIndex(null), [versionCount]);

  if (loadError) return <main className="center error">{loadError}</main>;
  if (!a) return <main className="center">Loading…</main>;

  const run = async (p: Promise<Artwork>) => {
    setActionError(null);
    try {
      setArtwork(await p);
    } catch (e) {
      setActionError((e as Error).message);
    }
  };

  const idx = viewIndex ?? a.versions.length - 1;
  const current = a.versions[idx];
  const previous = idx > 0 ? a.versions[idx - 1] : undefined;
  const promptChanged = prompt !== null && prompt !== a.artwork_prompt;

  return (
    <main className="workspace">
      {/* left column: artwork_photo + artwork_prompt */}
      <aside className="left">
        <figure className="card photo">
          <img src={a.artwork_photo.url} alt={current?.descriptive_description ?? 'Uploaded artwork'} />
        </figure>
        <div className="card">
          <label className="field">
            <span>Instruction</span>
            <textarea rows={3} value={prompt ?? ''} onChange={(e) => setPrompt(e.target.value)} disabled={!!a.busy} />
          </label>
          <button className="secondary" disabled={!!a.busy} onClick={() => run(api.generate(a.id, prompt ?? ''))}>
            {a.versions.length ? (promptChanged ? 'Generate again with new instruction' : 'Generate again') : 'Generate'}
          </button>
        </div>
        <RecordingRequestForm artwork={a} onChange={(r) => run(api.setRecordingRequest(a.id, r))} />
      </aside>

      {/* right column: generated artifacts */}
      <section className="right">
        {a.busy && (
          <div className="banner busy" role="status">
            <span className="spinner" /> {BUSY_LABEL[a.busy]}
          </div>
        )}
        {(a.error || actionError) && <div className="banner error">{actionError ?? a.error}</div>}

        {a.versions.length > 1 && (
          <nav className="versions" aria-label="Versions">
            {a.versions.map((v, i) => (
              <button key={i} className={i === idx ? 'on' : ''} onClick={() => setViewIndex(i)}>
                v{i + 1} · {v.kind}
              </button>
            ))}
          </nav>
        )}

        {!current && !a.busy && <p className="muted">No descriptions yet.</p>}

        {current && (
          <>
            <h1 className="title">{current.title}</h1>
            <StyleSelector
              version={current}
              previous={current.kind === 'revised' ? previous : undefined}
              selected={a.description_style}
              onSelect={(s) => run(api.setStyle(a.id, s))}
            />
            <div className="card questions">
              <h3>Questions about this artwork</h3>
              <ol>
                {current.questions.map((q) => (
                  <li key={q} className={previous && current.kind === 'revised' && !previous.questions.includes(q) ? 'new' : ''}>
                    {q}
                  </li>
                ))}
              </ol>
              {current.kind === 'revised' && previous && (
                <details>
                  <summary>Questions before the revision</summary>
                  <ol className="muted">
                    {previous.questions.map((q) => (
                      <li key={q}>{q}</li>
                    ))}
                  </ol>
                </details>
              )}
            </div>
          </>
        )}

        <UseRecordingPanel artwork={a} onSelect={(v) => run(api.setUseRecording(a.id, v))} />
      </section>
    </main>
  );
}
