// Process 2: style_preferences -> writing_examples -> writing_choice -> writing_style -> question_examples -> question_choice -> question_style
import { useState } from 'react';
import { api } from '../api.ts';
import type { Profile } from '../../shared/types.ts';
import { useAsync } from '../components/useAsync.ts';

export function SetupStyle({ profile, setProfile }: { profile: Profile; setProfile: (p: Profile) => void }) {
  const [prefs, setPrefs] = useState(profile.stylePreferences);
  const { busy, error, run } = useAsync();

  return (
    <section className="card">
      <h2>2 · Your writing style</h2>
      <p className="muted">How should your blog read, and how should the app ask you about your moments?</p>
      <label className="field">
        <span>How you like to write</span>
        <textarea rows={3} value={prefs} onChange={(e) => setPrefs(e.target.value)}
          placeholder="e.g. Short and funny, like a letter to friends. Not too flowery." />
      </label>
      <button className="primary" disabled={!!busy || !prefs.trim()} onClick={() => run('w', async () => setProfile(await api.p2Examples(prefs)))}>
        {busy === 'w' ? 'Writing examples…' : profile.writingExamples.length ? 'New examples' : 'Show me examples'}
      </button>

      {profile.writingExamples.length > 0 && (
        <div className="step">
          <h3>Which reads most like you?</h3>
          <div className="examples">
            {profile.writingExamples.map((ex, i) => (
              <button key={i} className={`example ${profile.writingChoice === i ? 'on' : ''}`} disabled={!!busy}
                onClick={() => run('wc', async () => setProfile(await api.p2WritingChoice(i)))}>
                <strong>{ex.label}</strong>
                <p>{ex.text}</p>
              </button>
            ))}
          </div>
          {busy === 'wc' && <div className="muted">Deriving your writing style…</div>}
        </div>
      )}

      {profile.writingStyle && (
        <div className="step">
          <h3>Your writing style</h3>
          <pre className="style">{profile.writingStyle}</pre>
          <button className="primary" disabled={!!busy} onClick={() => run('qe', async () => setProfile(await api.p2QuestionExamples()))}>
            {busy === 'qe' ? 'Writing example questions…' : profile.questionExamples.length ? 'New example questions' : 'Next: how should I ask you?'}
          </button>
        </div>
      )}

      {profile.questionExamples.length > 0 && (
        <div className="step">
          <h3>Which question would you rather answer?</h3>
          <p className="muted small">Imagine you just photographed a street musician by a fountain.</p>
          <div className="examples">
            {profile.questionExamples.map((ex, i) => (
              <button key={i} className={`example ${profile.questionChoice === i ? 'on' : ''}`} disabled={!!busy}
                onClick={() => run('qc', async () => setProfile(await api.p2QuestionChoice(i)))}>
                <strong>{ex.label}</strong>
                <p>“{ex.text}”</p>
              </button>
            ))}
          </div>
          {busy === 'qc' && <div className="muted">Deriving your question style…</div>}
        </div>
      )}

      {profile.questionStyle && (
        <div className="step">
          <h3>Question style</h3>
          <pre className="style">{profile.questionStyle}</pre>
        </div>
      )}
      {error && <div className="error">{error}</div>}
    </section>
  );
}
