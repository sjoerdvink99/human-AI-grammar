import { useState } from 'react';
import { api, type Comment, type Project, type Run } from './api.ts';

const EXAMPLES = [
  'A professional chef who is skeptical of shortcuts and quick recipes',
  'A 70-year-old who rarely uses the internet and found this video by accident',
  'A rival creator in the same niche who is a bit jealous',
];

/** Process 3: human specify custom_persona → model_5 generate persona_comment → tool_3 compose comments_2. */
export function CustomPersona({ project, run, onComments }: { project: Project; run: Run; onComments: (c: Comment[]) => void }) {
  const [persona, setPersona] = useState(''); // custom_persona
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [last, setLast] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setError('');
    try {
      const out = await api.customComment(project.id, run.id, persona);
      onComments(out.comments);
      setLast(`@${out.persona.name} commented — it is at the top of the comment section.`);
      setPersona('');
      document.querySelector('.comment-section')?.scrollIntoView({ behavior: 'smooth' });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card custom-persona">
      <h3>Invite a specific viewer</h3>
      <p className="muted small">Describe someone you want to hear from. They watch the video and leave a comment.</p>
      <textarea rows={3} value={persona} onChange={(e) => setPersona(e.target.value)} placeholder="e.g. A nutritionist who cares about sugar content" disabled={busy} />
      <div className="examples">
        {EXAMPLES.map((ex) => (
          <button key={ex} className="chip as-button" onClick={() => setPersona(ex)} disabled={busy}>{ex}</button>
        ))}
      </div>
      {error && <div className="error small">{error}</div>}
      {last && <div className="ok small">{last}</div>}
      <button className="primary" onClick={submit} disabled={busy || persona.trim().length < 10}>
        {busy ? <><span className="spinner" /> Watching and writing…</> : 'Get their comment'}
      </button>
    </div>
  );
}
