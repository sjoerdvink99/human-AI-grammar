// Process 18: r1_3 -> [human specify] r39 -> [model_9 generate]~ r40 -> [tool translate] r1_8
import { useState } from 'react';
import { addGeneratedObject } from '../../../shared/scene';
import { api } from '../api';
import { useStudio } from '../store';
import { ImageView, Section, useJob } from '../ui';

export function TextObjectPanel() {
  const s = useStudio();
  const job = useJob();
  const [prompt, setPrompt] = useState(''); // r39
  const [r40, setR40] = useState<string | null>(null);

  async function generate() {
    const camera = s.camera; // placement uses the camera at request time
    const svg = await job.run('model_9 generating object…', () => api.textToObject(prompt));
    if (!svg) return;
    setR40(svg);
    // [tool translate] r1_3 + r40 -> r1_8: placed at the camera target as an upright cut-out
    let id = '';
    s.commitScene((cur) => {
      const r = addGeneratedObject(cur, camera, svg, prompt);
      id = r.id;
      return r.scene;
    }, 'r1_8', `added "${prompt.slice(0, 30)}"`);
    s.setSelectedIds([id]);
  }

  return (
    <div className="panel">
      <div className="row">
        <Section title="Describe an object" rep="r39">
          <textarea rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="e.g. an old wooden signpost" />
          <button className="primary" disabled={!prompt.trim() || !!job.busy} onClick={generate}>
            Generate and add to scene
          </button>
          {job.status}
          <small className="muted">The object is placed at the camera's look-at point, facing the camera. Move it with Select → Move here, or revert in Scene versions.</small>
        </Section>
        {r40 && (
          <Section title="Generated object" rep="r40">
            <ImageView svg={r40} className="thumb" checker />
          </Section>
        )}
      </div>
    </div>
  );
}
