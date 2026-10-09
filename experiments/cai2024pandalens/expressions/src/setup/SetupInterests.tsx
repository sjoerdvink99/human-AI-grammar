// Process 1: travel_preferences -> interest_questions -> interest_answers -> interest_options -> interest_categories
import { useEffect, useState } from 'react';
import { api } from '../api.ts';
import type { Profile } from '../../shared/types.ts';
import { useAsync } from '../components/useAsync.ts';

export function SetupInterests({ profile, setProfile }: { profile: Profile; setProfile: (p: Profile) => void }) {
  const [prefs, setPrefs] = useState(profile.travelPreferences);
  const [answers, setAnswers] = useState<string[]>([]);
  const [picked, setPicked] = useState<string[]>(profile.interestCategories);
  const { busy, error, run } = useAsync();

  // interest_answers is stored as "Q: … / A: …" text; restore per-question fields from it.
  useEffect(() => {
    const parts = profile.interestQuestions.map((q) => {
      const m = profile.interestAnswers.split(`Q: ${q}\nA: `)[1];
      return m ? m.split('\n\nQ: ')[0] : '';
    });
    setAnswers(parts);
  }, [profile.interestQuestions]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setPicked(profile.interestCategories), [profile.interestCategories]);

  const answersText = profile.interestQuestions
    .map((q, i) => (answers[i]?.trim() ? `Q: ${q}\nA: ${answers[i].trim()}` : ''))
    .filter(Boolean)
    .join('\n\n');

  const toggle = (c: string) => setPicked((p) => (p.includes(c) ? p.filter((x) => x !== c) : [...p, c]));
  const saved = profile.interestCategories.length > 0 && picked.length === profile.interestCategories.length && picked.every((c) => profile.interestCategories.includes(c));

  return (
    <section className="card">
      <h2>1 · Your interests</h2>
      <p className="muted">What should the camera look out for on this trip?</p>
      <label className="field">
        <span>Your trip and what you enjoy</span>
        <textarea rows={3} value={prefs} onChange={(e) => setPrefs(e.target.value)}
          placeholder="e.g. Two weeks in Lisbon and Porto. I love old tiles, coffee, little bookshops and sunsets over the river." />
      </label>
      <button className="primary" disabled={!!busy || !prefs.trim()} onClick={() => run('q', async () => setProfile(await api.p1Questions(prefs)))}>
        {busy === 'q' ? 'Thinking of questions…' : profile.interestQuestions.length ? 'Ask new questions' : 'Continue'}
      </button>

      {profile.interestQuestions.length > 0 && (
        <div className="step">
          <h3>A few questions</h3>
          {profile.interestQuestions.map((q, i) => (
            <label key={q} className="field">
              <span>{q}</span>
              <input value={answers[i] ?? ''} onChange={(e) => setAnswers((a) => { const n = [...a]; n[i] = e.target.value; return n; })} />
            </label>
          ))}
          <button className="primary" disabled={!!busy || !answersText} onClick={() => run('o', async () => setProfile(await api.p1Options(answersText)))}>
            {busy === 'o' ? 'Suggesting categories…' : profile.interestOptions.length ? 'Suggest again' : 'Suggest interest categories'}
          </button>
        </div>
      )}

      {profile.interestOptions.length > 0 && (
        <div className="step">
          <h3>Pick what to capture</h3>
          <div className="chips selectable">
            {profile.interestOptions.map((c) => (
              <button key={c} className={`chip ${picked.includes(c) ? 'on' : ''}`} onClick={() => toggle(c)}>{c}</button>
            ))}
          </div>
          <button className="primary" disabled={!!busy || !picked.length || saved} onClick={() => run('c', async () => setProfile(await api.p1Categories(picked)))}>
            {saved ? '✓ Interests saved' : 'Save interests'}
          </button>
        </div>
      )}
      {error && <div className="error">{error}</div>}
    </section>
  );
}
