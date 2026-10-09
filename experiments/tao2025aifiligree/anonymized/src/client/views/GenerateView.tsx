// Process 1: (r1 prompt) -> [human specify] -> (r1 + r2 settings) -> [model generate]~
//            -> (r3 candidates)* -> [human select] -> (r4 chosenImage)
import { useState } from 'react';
import {
  ASPECTS, PALETTES, STYLES, type GenerationSettings, type ImageArtifact,
} from '../../shared/types';
import { api, svgUrl } from '../api';
import { Busy, ErrorBox } from '../components/Busy';
import { useRun } from '../useRun';

interface Props {
  chosen: ImageArtifact | null;
  onChoose: (img: ImageArtifact) => void;
  onUseAsReference: (img: ImageArtifact) => void;
}

function Choice<T extends string>({ label, options, value, onChange }: {
  label: string; options: readonly T[]; value: T; onChange: (v: T) => void;
}) {
  return (
    <div className="field">
      <label>{label}</label>
      <div className="toggles">
        {options.map((o) => (
          <button key={o} className={o === value ? 'on' : ''} onClick={() => onChange(o)} type="button">
            {o}
          </button>
        ))}
      </div>
    </div>
  );
}

export function GenerateView({ chosen, onChoose, onUseAsReference }: Props) {
  const [prompt, setPrompt] = useState(''); // r1
  const [settings, setSettings] = useState<GenerationSettings>({ // r2
    style: 'flat illustration', aspectRatio: '1:1', palette: 'any', count: 4,
  });
  const [candidates, setCandidates] = useState<ImageArtifact[]>([]); // r3*
  const [highlight, setHighlight] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const { busy, error, run, cancel } = useRun();

  const set = <K extends keyof GenerationSettings>(k: K, v: GenerationSettings[K]) =>
    setSettings((s) => ({ ...s, [k]: v }));

  const generate = () =>
    run(async (signal) => {
      const out = await api.generate({ prompt, settings }, signal);
      setCandidates(out.candidates);
      setWarnings(out.errors);
      setHighlight(null);
    });

  const picked = candidates.find((c) => c.id === highlight) ?? null;

  return (
    <div className="split">
      <section className="panel controls">
        <h2>1 · Describe</h2>
        <div className="field">
          <label htmlFor="prompt">Prompt</label>
          <textarea
            id="prompt"
            rows={4}
            value={prompt}
            placeholder="e.g. a lighthouse on a rocky coast at sunset"
            onChange={(e) => setPrompt(e.target.value)}
          />
        </div>
        <h2>2 · Settings</h2>
        <Choice label="Style" options={STYLES} value={settings.style} onChange={(v) => set('style', v)} />
        <Choice label="Aspect ratio" options={ASPECTS} value={settings.aspectRatio} onChange={(v) => set('aspectRatio', v)} />
        <Choice label="Palette" options={PALETTES} value={settings.palette} onChange={(v) => set('palette', v)} />
        <div className="field">
          <label>Candidates: {settings.count}</label>
          <input type="range" min={1} max={6} value={settings.count} onChange={(e) => set('count', Number(e.target.value))} />
        </div>
        <button className="primary" disabled={busy || !prompt.trim()} onClick={generate}>
          {candidates.length ? 'Regenerate' : 'Generate'}
        </button>
        {busy && <Busy label={`Generating ${settings.count} candidates`} onCancel={cancel} />}
        <ErrorBox error={error} />
        {warnings.length > 0 && <div className="warn">{warnings.length} candidate(s) failed: {warnings[0]}</div>}
      </section>

      <section className="panel main">
        <h2>3 · Pick a candidate</h2>
        {candidates.length === 0 && !busy && <p className="muted">Candidates appear here.</p>}
        <div className="gallery">
          {candidates.map((c) => (
            <button
              key={c.id}
              className={`thumb${c.id === highlight ? ' selected' : ''}${c.id === chosen?.id ? ' chosen' : ''}`}
              onClick={() => setHighlight(c.id)}
              onDoubleClick={() => onChoose(c)}
            >
              <img src={svgUrl(c.svg)} alt={c.title} />
              <span>{c.title}</span>
            </button>
          ))}
        </div>
        {picked && (
          <div className="actions">
            <button className="primary" onClick={() => onChoose(picked)}>Choose this image</button>
          </div>
        )}
        {chosen && (
          <div className="chosen-box">
            <h3>Chosen image</h3>
            <img src={svgUrl(chosen.svg)} alt={chosen.title} />
            <div className="actions">
              <span>{chosen.title}</span>
              <button onClick={() => onUseAsReference(chosen)}>Use as reference →</button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
