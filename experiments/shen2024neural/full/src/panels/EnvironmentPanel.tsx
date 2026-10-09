// P18 — Generate a surrounding sky environment.
import { useState } from 'react';
import { generate, useApp } from '../store';
import { svgToDataUrl } from '../tools/svgTools';
import { generateSky } from '../workflows';

export function EnvironmentPanel() {
  const app = useApp();
  const [prompt, setPrompt] = useState('');
  const skies = app.gallery.filter((g) => g.kind === 'sky_texture');
  const [chosen, setChosen] = useState<string | null>(null);
  const current = skies.find((s) => s.id === chosen) ?? skies[0];

  return (
    <div className="stack">
      <section>
        <h3>Sky environment <small>P18 · [human specify] → [model_9 generate]~ → [tool translate]</small></h3>
        <textarea rows={3} placeholder="sky_prompt — e.g. stormy dusk over a rocky coastline" value={prompt} onChange={(e) => setPrompt(e.target.value)} />
        <button
          className="primary"
          disabled={!prompt.trim()}
          onClick={async () => {
            const out = await generate(app, `P18 sky: “${prompt.slice(0, 40)}”`, async () => [await generateSky(prompt)]);
            if (out?.[0]) setChosen(out[0].id);
          }}
        >
          Generate sky_texture
        </button>
      </section>
      {skies.length > 0 && (
        <section>
          <h3>Review</h3>
          <div className="sky-list">
            {skies.map((s) => (
              <img key={s.id} className={s.id === current?.id ? 'on' : ''} src={svgToDataUrl(s.svg)} title={s.prompt} onClick={() => setChosen(s.id)} />
            ))}
          </div>
          {current && <div className="muted">{current.label}: {current.prompt}</div>}
          <button className="primary" disabled={!current} onClick={() => app.updateScene((s) => ({ ...s, sky: { svg: current!.svg } }))}>
            Apply to sky dome
          </button>
        </section>
      )}
      {app.scene.sky && (
        <section>
          <button onClick={() => app.updateScene((s) => ({ ...s, sky: null }))}>Remove sky dome</button>
        </section>
      )}
    </div>
  );
}
