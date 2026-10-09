import { useState } from 'react';
import { MODEL_IDS, MODEL_LABELS } from '../../shared/types.ts';
import { melodyFromMidi } from '../../shared/midi.ts';
import { useStore } from '../store.ts';
import { DEMO_PRIMERS } from '../demoPrimers.ts';
import { runGeneration } from '../api.ts';
import { playVoices } from '../audio.ts';
import { PianoRoll } from './PianoRoll.tsx';
import { ConstraintEditor } from './ConstraintEditor.tsx';

const MODEL_HELP: Record<string, string> = {
  variation: 'keeps the primer’s contour, varies details',
  continuation: 'writes a phrase that follows the primer',
  improvisation: 'free melodies inspired by the primer',
  rhythmic: 'keeps pitches, reshapes rhythm',
};

/** Process 1 & 6: primer + sampling_settings → [model generate]~ → [tool modify] */
export function GenerateView() {
  const { primer, primerOrigin, settings, generation, sessions, samples, set } = useStore();
  const [error, setError] = useState<string | null>(null);
  const [tempInput, setTempInput] = useState(settings.temperatures.join(', '));
  const totalRuns = settings.models.length * settings.temperatures.length;

  const onUpload = async (file: File) => {
    try {
      const m = melodyFromMidi(await file.arrayBuffer(), file.name.replace(/\.midi?$/i, ''));
      set({ primer: m, primerOrigin: 'uploaded' });
      setError(null);
    } catch (e) {
      setError(`Could not read MIDI: ${(e as Error).message}`);
    }
  };

  const updateTemps = (txt: string) => {
    setTempInput(txt);
    const temps = [...new Set(txt.split(/[,\s]+/).filter(Boolean).map(Number))].filter((t) => t > 0 && t <= 2);
    if (temps.length) set({ settings: { ...settings, temperatures: temps.sort((a, b) => a - b) } });
  };

  const canGenerate = !!primer && settings.models.length > 0 && settings.temperatures.length > 0 && !generation.running && (!settings.constraintsEnabled || settings.constraints.allowedPitchClasses.length > 0);

  return (
    <div className="generate-view">
      <section className="panel">
        <h2>Primer</h2>
        <p className="muted small">A short seed melody for the models. Upload a MIDI file or start from a demo motif.</p>
        <div className="row">
          <label className="button">
            Upload MIDI…
            <input type="file" accept=".mid,.midi,audio/midi" hidden onChange={(e) => e.target.files?.[0] && onUpload(e.target.files[0])} />
          </label>
          <select value="" onChange={(e) => e.target.value !== '' && set({ primer: DEMO_PRIMERS[Number(e.target.value)], primerOrigin: 'demo' })}>
            <option value="">Demo primers…</option>
            {DEMO_PRIMERS.map((d, i) => (
              <option key={d.name} value={i}>
                {d.name}
              </option>
            ))}
          </select>
        </div>
        {error && <p className="warn">{error}</p>}
        {primer && (
          <div className="primer-box">
            <div className="row">
              <strong>{primer.name}</strong>
              <span className="tag">{primerOrigin}</span>
              <span className="muted small">
                {primer.notes.length} notes · {primer.length / 16} bars
              </span>
              <span className="spacer" />
              <button className="icon" onClick={() => playVoices([primer.notes])}>
                ▶
              </button>
            </div>
            <PianoRoll voices={[primer.notes]} length={primer.length} width={520} height={160} colors={['#555']} />
          </div>
        )}
      </section>

      <section className="panel">
        <h2>Sampling settings</h2>
        <h3>Music models</h3>
        {MODEL_IDS.map((m) => (
          <label key={m} className="check">
            <input
              type="checkbox"
              checked={settings.models.includes(m)}
              onChange={(e) => set({ settings: { ...settings, models: e.target.checked ? [...settings.models, m] : settings.models.filter((x) => x !== m) } })}
            />
            <strong>{MODEL_LABELS[m]}</strong> <span className="muted small">— {MODEL_HELP[m]}</span>
          </label>
        ))}
        <h3>Temperatures</h3>
        <input className="wide" value={tempInput} onChange={(e) => updateTemps(e.target.value)} placeholder="e.g. 0.5, 1.0, 1.5" />
        <p className="muted small">Comma-separated values in (0, 2]. One generation run per model × temperature. Current: {settings.temperatures.join(', ')}</p>
        <h3>Samples per run</h3>
        <input type="range" min={2} max={16} value={settings.samplesPerRun} onChange={(e) => set({ settings: { ...settings, samplesPerRun: Number(e.target.value) } })} /> {settings.samplesPerRun}
        <h3>
          <label className="check inline">
            <input type="checkbox" checked={settings.constraintsEnabled} onChange={(e) => set({ settings: { ...settings, constraintsEnabled: e.target.checked } })} />
            Pitch-range &amp; chroma constraints
          </label>
        </h3>
        {settings.constraintsEnabled && <ConstraintEditor value={settings.constraints} onChange={(c) => set({ settings: { ...settings, constraints: c } })} />}
        <div className="generate-bar">
          <button className="primary" disabled={!canGenerate} onClick={() => runGeneration()}>
            {generation.running ? `Generating… ${generation.runsDone}/${generation.runsTotal}` : `Generate ${totalRuns * settings.samplesPerRun} samples (${totalRuns} runs)`}
          </button>
          {generation.running && <span className="spinner" />}
        </div>
        {generation.log.length > 0 && (
          <div className="log">
            {generation.log.map((l, i) => (
              <div key={i} className={l.kind}>
                {l.text}
              </div>
            ))}
          </div>
        )}
        {!generation.running && generation.log.some((l) => l.kind === 'ok') && (
          <button onClick={() => set({ tab: 'explore' })}>Explore the samples →</button>
        )}
      </section>

      <section className="panel">
        <h2>Sessions</h2>
        {sessions.length === 0 && <p className="muted">No generations yet.</p>}
        {[...sessions].reverse().map((s) => (
          <div key={s.id} className="session-row">
            <strong>#{s.id}</strong> {s.primer.name} <span className="tag">{s.primerOrigin}</span>
            <div className="muted small">
              {s.settings.models.map((m) => MODEL_LABELS[m]).join(', ')} · T {s.settings.temperatures.join('/')} · {samples.filter((x) => x.session === s.id).length} samples
            </div>
            <button className="link" onClick={() => set({ primer: s.primer, primerOrigin: s.primerOrigin, settings: s.settings })}>
              Reuse settings
            </button>
            <button className="link" onClick={() => set({ activeSessions: [s.id], tab: 'explore', selectedIds: [] })}>
              Explore
            </button>
          </div>
        ))}
      </section>
    </div>
  );
}
