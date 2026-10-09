// Process 1 start state: prompt_1 + image_count_1 + model_choice_1
import { useState } from 'react';
import { useApp } from '../store';
import { runProcess1 } from '../actions';
import { MODEL_CHOICES, type ModelChoice } from '../../shared/types';
import { OpStatus, useAnyBusy } from './common';

export function PromptForm() {
  const project = useApp((s) => s.project);
  const [prompt, setPrompt] = useState(project.prompts[0] ?? 'a portrait photo of a doctor');
  const [count, setCount] = useState(project.imageCount);
  const [model, setModel] = useState<ModelChoice>(project.modelChoice);
  const busy = useAnyBusy();
  const go = () => {
    if (project.images.length && !confirm('Start a new audit? The current images, criteria and notes will be replaced.')) return;
    runProcess1(prompt, count, model);
  };
  return (
    <div className="prompt-form">
      <input
        className="prompt-input"
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && !busy && go()}
        placeholder="Text-to-image prompt to audit"
        aria-label="Prompt"
      />
      <label title="Number of images">
        Images
        <input type="number" min={2} max={24} value={count} onChange={(e) => setCount(Math.max(2, Math.min(24, Number(e.target.value) || 2)))} />
      </label>
      <div className="segmented" role="radiogroup" aria-label="Image model">
        {MODEL_CHOICES.map((m) => (
          <button key={m} role="radio" aria-checked={model === m} className={model === m ? 'on' : ''} onClick={() => setModel(m)}>{m}</button>
        ))}
      </div>
      <button className="primary" disabled={busy || !prompt.trim()} onClick={go}>Generate & analyse</button>
      <OpStatus op="p1" onRetry={go} />
    </div>
  );
}
