import { useStore } from '../store.ts';
import { PianoRoll } from './PianoRoll.tsx';
import { playVoices } from '../audio.ts';
import type { ExportedFile } from '../../shared/types.ts';

/** exported_samples / exported_polyphonic_samples; process 6 starts here ("Use as primer"). */
export function ExportsView() {
  const { exports, set } = useStore();
  const mono = exports.filter((e) => e.kind === 'mono');
  const poly = exports.filter((e) => e.kind === 'poly');

  // Process 6: [human select] exported sample → primer_2
  const useAsPrimer = (f: ExportedFile) =>
    set({ primer: { name: `Motif ${f.id}`, notes: f.voices[0], length: f.length }, primerOrigin: `export ${f.id}`, tab: 'generate' });

  const list = (files: ExportedFile[], primer: boolean) =>
    files.length === 0 ? (
      <p className="muted">Nothing exported yet.</p>
    ) : (
      <div className="export-grid">
        {[...files].reverse().map((f) => (
          <div key={f.url} className="export-card">
            <div className="row">
              <strong>{f.id}</strong>
              <span className="muted small">{Object.values(f.meta).join(' · ')}</span>
              <span className="spacer" />
              <button className="icon" onClick={() => playVoices(f.voices)}>
                ▶
              </button>
            </div>
            <PianoRoll voices={f.voices} length={f.length} width={280} height={90} axis={false} />
            <div className="row">
              <a href={f.url} download={f.filename}>
                {f.filename}
              </a>
              <span className="spacer" />
              {primer && (
                <button className="primary small" onClick={() => useAsPrimer(f)}>
                  Use as primer →
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    );

  return (
    <div className="exports-view">
      <section className="panel">
        <h2>Exported motifs</h2>
        <p className="muted small">Saved as MIDI under <code>exports/</code> on the server. Pick one as the primer for a new generation session.</p>
        {list(mono, true)}
      </section>
      <section className="panel">
        <h2>Exported polyphonic snippets</h2>
        {list(poly, false)}
      </section>
    </div>
  );
}
