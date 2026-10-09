import { useRef, useState } from 'react';
import { orderedSlots, selectNextSlot } from '../plan';
import type { Book, Question, SessionPlan } from '../types';
import { PageView } from './Scene';

interface Props {
  book: Book;
  questions: Question[]; // r9
  plan: SessionPlan; // r15
  onExit: () => void;
}

/**
 * Process 8 (parent-led reading): [tool_1 select] r21 → [human_1 translate] r22.
 * The tool picks the next planned question; the parent asks it aloud and the app records it.
 */
export function ParentReadView({ book, questions, plan, onExit }: Props) {
  const slots = orderedSlots(plan);
  const [cursor, setCursor] = useState<number | null>(() => selectNextSlot(plan, questions, 0)); // r21
  const [recordings, setRecordings] = useState<Record<string, string>>({}); // r22 per question (object URLs)
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recRef = useRef<MediaRecorder | null>(null);

  const current = cursor === null ? undefined : questions.find((q) => q.id === slots[cursor]?.questionId);

  async function startRec() {
    if (!current) return;
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      const qid = current.id;
      rec.ondataavailable = (e) => chunks.push(e.data);
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const url = URL.createObjectURL(new Blob(chunks, { type: rec.mimeType }));
        setRecordings((r) => ({ ...r, [qid]: url }));
      };
      rec.start();
      recRef.current = rec;
      setRecording(true);
    } catch (e) {
      setError(`Microphone not available: ${(e as Error).message}`);
    }
  }
  function stopRec() {
    recRef.current?.stop();
    setRecording(false);
  }

  const next = () => cursor !== null && setCursor(selectNextSlot(plan, questions, cursor + 1));

  return (
    <div className="reading parent">
      <div className="reading-head">
        <h2>{book.title} — you ask</h2>
        <button className="small" onClick={onExit}>Exit reading</button>
      </div>

      {!current ? (
        <div className="center">
          <p className="big-text">All questions asked.</p>
          <RecordingList questions={questions} recordings={recordings} />
          <button className="primary" onClick={() => setCursor(selectNextSlot(plan, questions, 0))}>Start over</button>
        </div>
      ) : (
        <div className="presentation">
          <div className="pages"><PageView page={book.pages[current.page]} index={current.page} /></div>
          <div className="ask parent-card">
            <p className="muted">After reading page {current.page + 1}, ask:</p>
            <p className="qtext big-text">“{current.question}”</p>
            <p className="muted">Possible answers: {current.choices.join(' · ')} (best: <strong>{current.answer}</strong>)</p>
            <div className="qactions">
              {!recording ? (
                <button className="primary" onClick={startRec}>● Record as you ask</button>
              ) : (
                <button className="danger" onClick={stopRec}>■ Stop</button>
              )}
              <button onClick={next} disabled={recording}>Next question →</button>
            </div>
            {recordings[current.id] && <audio controls src={recordings[current.id]} />}
            {error && <div className="error">{error}</div>}
          </div>
        </div>
      )}
    </div>
  );
}

function RecordingList({ questions, recordings }: { questions: Question[]; recordings: Record<string, string> }) {
  const recorded = questions.filter((q) => recordings[q.id]);
  if (!recorded.length) return null;
  return (
    <ul className="recordings">
      {recorded.map((q) => (
        <li key={q.id}>{q.question}<br /><audio controls src={recordings[q.id]} /></li>
      ))}
    </ul>
  );
}
