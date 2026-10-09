// Processes 14, 15, 16.
import { useState } from 'react';
import { useStore } from '../store.ts';
import { composeWithModifiers } from '../lib/compose.ts';
import { activeModifiers, GenerateButton, ModifierEditor } from './common.tsx';

export function Quick() {
  const modifiers = useStore((s) => s.modifiers);
  const [subject, setSubject] = useState(''); // r45
  const [prompt, setPrompt] = useState(''); // r48
  const [passage, setPassage] = useState(''); // r50

  return (
    <div className="panel">
      <section>
        <h3>Your own subject × modifiers</h3>
        <p className="hint">Write a subject; it is combined with every active modifier.</p>
        <input value={subject} placeholder="e.g. a lighthouse keeper feeding gulls" onChange={(e) => setSubject(e.target.value)} />
        <ModifierEditor />
        <GenerateButton
          source="P14 · Own subject"
          prompts={subject.trim() ? composeWithModifiers([subject.trim()], activeModifiers(modifiers)) : []}
        />
      </section>

      <section>
        <h3>Exact prompt</h3>
        <p className="hint">Sent to the image model as written.</p>
        <textarea rows={3} value={prompt} placeholder="Full image prompt…" onChange={(e) => setPrompt(e.target.value)} />
        <GenerateButton source="P15 · Exact prompt" label="Generate image" prompts={prompt.trim() ? [prompt.trim()] : []} />
      </section>

      <section>
        <h3>Illustrate a passage</h3>
        <p className="hint">The image model reads the passage itself and picks what to draw.</p>
        <textarea rows={5} value={passage} placeholder="Paste a paragraph…" onChange={(e) => setPassage(e.target.value)} />
        <GenerateButton
          source="P16 · Passage"
          label="Illustrate"
          mode="passage"
          prompts={passage.trim() ? [passage.trim()] : []}
        />
      </section>
    </div>
  );
}
