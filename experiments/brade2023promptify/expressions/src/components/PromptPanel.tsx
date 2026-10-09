// P7 (human modify image_prompt), P15 (human modify negative_prompt),
// P8 first half (human specify negative prompt + settings → model_3 generate~).
import { api } from '../api';
import { analyseMissing } from '../analysis';
import { useStore } from '../store';
import { useAsync } from '../useAsync';
import { Spinner } from './Spinner';
import type { GenerationSettings } from '../../shared/types';

export function PromptPanel() {
  const { imagePrompt, promptVersions, negativePrompt, generationSettings: gs, set, setImagePrompt, addImages } = useStore();

  const generate = useAsync(async () => {
    const { images, requested } = await api.generate({ imagePrompt, negativePrompt, settings: gs });
    addImages(images);
    set({ hiddenPrompts: useStore.getState().hiddenPrompts.filter((p) => p !== imagePrompt), generationSettings: { ...gs, seed: gs.seed + gs.numImages } });
    analyseMissing(); // P9 + P13 start for the new images
    if (images.length < requested) throw new Error(`${requested - images.length} of ${requested} images failed validation and were dropped.`);
  });

  const setGs = (patch: Partial<GenerationSettings>) => set({ generationSettings: { ...gs, ...patch } });
  const earlier = promptVersions.slice(0, -1).reverse();

  return (
    <section className="panel">
      <h2><span className="step">3</span> Prompt &amp; generate</h2>
      <label className="field">
        <span>Image prompt</span>
        <textarea
          rows={5}
          value={imagePrompt}
          placeholder="Pick a styled prompt above, or write your own."
          onChange={(e) => setImagePrompt(e.target.value, 'edited')}
        />
      </label>
      {earlier.length > 0 && (
        <details className="versions">
          <summary>{earlier.length} earlier version{earlier.length > 1 ? 's' : ''}</summary>
          <ul>
            {earlier.map((v) => (
              <li key={v.at}>
                <span className="tag">{v.source}{v.note ? ` · ${v.note}` : ''}</span>
                <span className="vtext">{v.text}</span>
                <button className="link" onClick={() => setImagePrompt(v.text, 'revert')}>Restore</button>
              </li>
            ))}
          </ul>
        </details>
      )}
      <label className="field">
        <span>Negative prompt</span>
        <textarea rows={2} value={negativePrompt} placeholder="What to avoid, e.g. “text, people, blur”" onChange={(e) => set({ negativePrompt: e.target.value })} />
      </label>
      <div className="settings">
        <label>Images
          <input type="number" min={1} max={6} value={gs.numImages} onChange={(e) => setGs({ numImages: Math.max(1, Math.min(6, Number(e.target.value) || 1)) })} />
        </label>
        <label>Aspect
          <select value={gs.aspect} onChange={(e) => setGs({ aspect: e.target.value as GenerationSettings['aspect'] })}>
            <option value="square">Square</option><option value="landscape">Landscape</option><option value="portrait">Portrait</option>
          </select>
        </label>
        <label>Detail
          <select value={gs.detail} onChange={(e) => setGs({ detail: e.target.value as GenerationSettings['detail'] })}>
            <option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option>
          </select>
        </label>
        <label>Seed
          <input type="number" value={gs.seed} onChange={(e) => setGs({ seed: Math.floor(Number(e.target.value) || 0) })} />
        </label>
      </div>
      <button className="primary" disabled={!imagePrompt.trim() || generate.loading} onClick={() => void generate.run()}>
        {generate.loading ? <Spinner label={`Generating ${gs.numImages} image${gs.numImages > 1 ? 's' : ''}…`} /> : 'Generate images'}
      </button>
      {generate.error && <p className="error">{generate.error}</p>}
    </section>
  );
}
