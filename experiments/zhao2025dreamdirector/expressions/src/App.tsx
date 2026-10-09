import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Actor, Locked } from './components';
import { loadSession, progress, saveSession } from './session';
import { emptySession, type Session } from './types';
import Process1 from './steps/Process1';
import Process2 from './steps/Process2';
import Process3 from './steps/Process3';
import Process4 from './steps/Process4';
import Process5 from './steps/Process5';

export default function App() {
  const [s, setS] = useState<Session>(loadSession);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const update = useCallback((patch: Partial<Session>) => setS((prev) => ({ ...prev, ...patch })), []);
  useEffect(() => saveSession(s), [s]);

  const p = progress(s);
  const stages = [
    { n: 1, title: 'Map the nightmare', open: true, done: p.p1 },
    { n: 2, title: 'Rescript & illustrate', open: p.p1, done: p.p2 },
    { n: 3, title: 'Refine the images', open: s.dreamImages.length > 0, done: false },
    { n: 4, title: 'Meditation & check-in', open: p.p2, done: p.p4 && s.reviewEmotions.length > 0 },
    { n: 5, title: 'Picture book', open: p.p4, done: p.p5 },
  ];

  const reset = () => {
    if (!confirm('Start a new session? The current one will be cleared.')) return;
    setAudioUrl(null);
    setS(emptySession());
  };

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand">
          <span className="moon">☾</span> Dream Rescripting Studio
        </div>
        <nav>
          {stages.map((st) => (
            <a key={st.n} href={`#p${st.n}`} className={`nav ${st.open ? '' : 'nav-locked'} ${st.done ? 'nav-done' : ''}`}>
              <span className="nav-n">{st.done ? '✓' : st.n}</span>
              {st.title}
            </a>
          ))}
        </nav>
        <div className="legend">
          <div><Actor who="dreamer" /> picks and feels</div>
          <div><Actor who="guide" /> writes, reviews, reads</div>
          <div><Actor who="model_1" /> writes text</div>
          <div><Actor who="model_2" /> draws</div>
        </div>
        <button className="secondary" onClick={reset}>Start over</button>
        <p className="disclaimer">
          A support tool for a dreamer and a guide working together. It does not replace professional care.
        </p>
      </aside>

      <main>
        <Stage n={1} title="Map the nightmare" open>
          <Process1 s={s} update={update} />
        </Stage>
        <Stage n={2} title="Rescript the dream and illustrate the new ending" open={p.p1} lockedText="Finish stage 1 first.">
          <Process2 s={s} update={update} />
        </Stage>
        <Stage n={3} title="Refine the images" open={s.dreamImages.length > 0} lockedText="Available once illustrations exist.">
          <Process3 s={s} update={update} />
        </Stage>
        <Stage n={4} title="Meditation and emotional check-in" open={p.p2} lockedText="Available once the new ending is illustrated.">
          <Process4 s={s} update={update} audioUrl={audioUrl} setAudioUrl={setAudioUrl} />
        </Stage>
        <Stage n={5} title="Picture book" open={p.p4} lockedText="Available once the guide approves the meditation script.">
          <Process5 s={s} update={update} />
        </Stage>
      </main>
    </div>
  );
}

function Stage({ n, title, open, lockedText, children }: { n: number; title: string; open: boolean; lockedText?: string; children: ReactNode }) {
  return (
    <section id={`p${n}`} className="stage">
      <h2>
        <span className="stage-n">{n}</span> {title}
      </h2>
      {open ? children : <Locked>{lockedText}</Locked>}
    </section>
  );
}
