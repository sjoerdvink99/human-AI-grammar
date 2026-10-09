import { useState } from 'react';
import type { Project } from '../../../shared/types.ts';
import { api } from '../api.ts';

const EXAMPLES = [
  'A 15-year-old who has never heard of this topic and gets bored quickly',
  'A domain expert with 20 years of experience who is picky about accuracy',
  'A viewer who clicked because of the thumbnail and feels it was misleading',
  'Someone watching on a phone with the sound off',
];

/**
 * Process 3 — Persona Crafting.
 * human specify: describe an audience persona (custom_persona).
 * model_5 generate~ writes that persona's comment; tool_3 compose adds it to the comment section.
 */
export function PersonaCrafter({ project, onUpdate }: { project: Project; onUpdate: (p: Project) => void }) {
  const [persona, setPersona] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      onUpdate(await api.personaComment(project.id, persona.trim(), name.trim().replace(/^@/, '')));
      setPersona('');
      setName('');
      document.querySelector('.comment-list')?.scrollIntoView({ behavior: 'smooth' });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card crafter">
      <h2>Hear from a specific viewer</h2>
      <p className="muted small">Describe someone whose reaction you want to know. Their comment will appear at the top of the comment section, and you can reply to it.</p>
      <form onSubmit={submit}>
        <textarea rows={5} value={persona} onChange={(e) => setPersona(e.target.value)} placeholder="Who are they? What do they care about, know, or expect from this video?" maxLength={1500} />
        <div className="chips">
          {EXAMPLES.map((x) => <button type="button" key={x} className="chip clickable" onClick={() => setPersona(x)}>{x}</button>)}
        </div>
        <label className="small">Handle <span className="muted">(optional)</span><input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. curious_teen" maxLength={40} /></label>
        {error && <p className="error small">{error}</p>}
        <button className="primary" disabled={busy || persona.trim().length < 10}>{busy ? 'Writing comment…' : 'Generate comment'}</button>
      </form>
      {project.customPersonas.length > 0 && (
        <>
          <h3>Your personas</h3>
          <ul className="custom-personas">
            {project.customPersonas.map((p) => (
              <li key={p.id}>
                <strong>@{p.name}</strong> <span className="muted small">{p.description}</span>
                <button className="link" onClick={() => setPersona(p.description)}>reuse</button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
