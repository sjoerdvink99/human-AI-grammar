import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { advanceAfterAnswer, orderedSlots, selectNextSlot } from '../plan';
import type { Book, ChildAnswer, Question, SessionPlan, Tone } from '../types';
import { PageView } from './Scene';

interface Props {
  book: Book;
  questions: Question[]; // r9
  plan: SessionPlan; // r15
  onExit: () => void;
}

type Phase = 'idle' | 'tone' | 'speaking' | 'waiting' | 'done';

/**
 * Process 7 (AI-led reading with the child, human_2):
 * [tool_1 select] r16 → [model select] r17 → [tool_2 translate] r18 → [tool_3 execute] r19
 * → [human_2 specify] r20 → [tool_1 select] (loop to next r16).
 */
export function ReadingView({ book, questions, plan, onExit }: Props) {
  const slots = orderedSlots(plan);
  const [cursor, setCursor] = useState<number | null>(null); // index into slots → r16
  const [started, setStarted] = useState(false);
  const [phase, setPhase] = useState<Phase>('idle');
  const [tone, setTone] = useState<Tone | null>(null); // r17
  const [picked, setPicked] = useState<string | null>(null);
  const [round, setRound] = useState(0); // bumps on "say it again"
  const [note, setNote] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement>(null);

  const current: Question | undefined = cursor === null ? undefined : questions.find((q) => q.id === slots[cursor]?.questionId); // r16

  function start() {
    setStarted(true);
    const first = selectNextSlot(plan, questions, 0); // [tool_1 select]
    setCursor(first);
    if (first === null) setPhase('done');
  }

  // Each time a new r16 is selected (or repeated), run model select → translate → execute.
  useEffect(() => {
    if (!started || !current) return;
    let cancelled = false;
    setPicked(null);
    setNote(null);
    (async () => {
      setPhase('tone');
      let t: Tone = 'cheerful';
      try {
        t = (await api.tone(book.id, current)).tone; // [model select] r17
      } catch {
        setNote('Could not choose a voice tone; using cheerful.');
      }
      if (cancelled) return;
      setTone(t);
      setPhase('speaking');
      const text = `${current.question} Is it: ${current.choices.slice(0, -1).join(', ')}, or ${current.choices[current.choices.length - 1]}?`;
      const audio = audioRef.current!;
      audio.src = api.ttsUrl(text, t); // [tool_2 translate] r18
      audio.onended = () => !cancelled && setPhase('waiting');
      audio.onerror = () => {
        // Server TTS unavailable → browser speech synthesis fallback.
        if (cancelled) return;
        const u = new SpeechSynthesisUtterance(text);
        u.onend = () => !cancelled && setPhase('waiting');
        speechSynthesis.speak(u);
      };
      try {
        await audio.play(); // [tool_3 execute] r19
      } catch {
        if (!cancelled) setPhase('waiting');
      }
    })();
    return () => {
      cancelled = true;
      audioRef.current?.pause();
      speechSynthesis.cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [started, cursor, round]);

  // [human_2 specify] r20 → [tool_1 select]
  function answer(a: ChildAnswer) {
    if (cursor === null) return;
    if (a.kind === 'choice') {
      setPicked(a.choice);
      setTimeout(() => {
        const next = advanceAfterAnswer(plan, questions, cursor, a);
        setCursor(next);
        if (next === null) setPhase('done');
      }, 900);
    } else {
      setRound((r) => r + 1);
    }
  }

  // Show every page from the previous question up to the current question's page.
  const prevPage = cursor !== null && cursor > 0 ? (slots[cursor - 1]?.page ?? -1) + 1 : 0;
  const pages = current ? book.pages.map((p, i) => ({ p, i })).filter(({ i }) => i >= Math.min(prevPage, current.page) && i <= current.page) : [];

  return (
    <div className="reading child">
      <audio ref={audioRef} />
      <div className="reading-head">
        <h2>{book.title}</h2>
        <button className="small" onClick={onExit}>Exit reading</button>
      </div>

      {!started && (
        <div className="center">
          <p>Read the story together. The app will ask questions along the way.</p>
          <button className="primary big" onClick={start}>▶ Start</button>
        </div>
      )}

      {started && phase === 'done' && (
        <div className="center">
          <p className="big-text">🎉 The end! Great listening.</p>
          <button className="primary" onClick={() => { setStarted(false); setCursor(null); setPhase('idle'); }}>Read again</button>
        </div>
      )}

      {started && current && phase !== 'done' && (
        <div className="presentation">
          <div className="pages">{pages.map(({ p, i }) => <PageView key={i} page={p} index={i} />)}</div>
          <div className="ask">
            <div className="status">
              {phase === 'tone' && '…'}
              {phase === 'speaking' && `🔊 ${tone ?? ''}`}
              {phase === 'waiting' && 'Your turn!'}
            </div>
            <p className="qtext big-text">{current.question}</p>
            <div className="answer-buttons">
              {current.choices.map((c) => (
                <button key={c} className={`answer-btn ${picked === c ? 'picked' : ''}`} disabled={phase === 'tone' || !!picked} onClick={() => answer({ kind: 'choice', choice: c })}>
                  {c}
                </button>
              ))}
            </div>
            <button className="small" disabled={phase === 'tone' || !!picked} onClick={() => answer({ kind: 'again' })}>🔁 Say it again</button>
            {picked && <p className="muted">Thanks! Let's keep reading…</p>}
            {note && <p className="muted">{note}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
