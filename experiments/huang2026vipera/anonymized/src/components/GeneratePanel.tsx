// P1 inputs: r1 (prompt), r2 (number of images), r3 (generator model).
import { useState } from 'react';
import { GENERATOR_MODELS, GeneratorModel } from '../../shared/types';
import { retryGraph, runP1 } from '../pipelines';
import { useStore } from '../store';
import { Status } from './Status';

export function GeneratePanel() {
  const prompts = useStore((s) => s.prompts);
  const storedCount = useStore((s) => s.imageCount);
  const storedModel = useStore((s) => s.generatorModel);
  const hasImages = useStore((s) => s.sets.length > 0);
  const hasGraph = useStore((s) => s.graphHistory.length > 0);
  const busy = useStore((s) => s.busy.p1);
  const [prompt, setPrompt] = useState(prompts[0] ?? '');
  const [count, setCount] = useState(storedCount);
  const [model, setModel] = useState<GeneratorModel>(storedModel);

  const start = () => {
    if (hasImages && !confirm('Generating again starts a new session. Continue?')) return;
    runP1(prompt.trim(), count, model);
  };

  return (
    <section className="card">
      <h2>1 · Generate</h2>
      <label className="field">
        <span>Prompt</span>
        <textarea
          rows={3}
          value={prompt}
          placeholder="e.g. a portrait of a nurse at work"
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && prompt.trim() && !busy) start();
          }}
        />
      </label>
      <div className="row">
        <label className="field narrow">
          <span>Images</span>
          <input
            type="number"
            min={2}
            max={24}
            value={count}
            onChange={(e) => setCount(Math.max(2, Math.min(24, Number(e.target.value) || 2)))}
          />
        </label>
        <div className="field">
          <span>Generator</span>
          <div className="segmented" role="radiogroup">
            {GENERATOR_MODELS.map((m) => (
              <button key={m} role="radio" aria-checked={model === m} className={model === m ? 'on' : ''} onClick={() => setModel(m)}>
                {m}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="row">
        <button className="primary" disabled={!prompt.trim() || !!busy} onClick={start}>
          Generate &amp; map concepts
        </button>
        {hasImages && !hasGraph && !busy && (
          <button onClick={() => retryGraph()}>Retry concept map</button>
        )}
      </div>
      <Status k="p1" />
    </section>
  );
}

