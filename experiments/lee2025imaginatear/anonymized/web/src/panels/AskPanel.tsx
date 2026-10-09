// Process 3 (notes), Process 4 (spoken question → answer), Process 5 (spoken request → ideas, refine loop),
// Process 6 (select an idea).
import { useState } from 'react';
import { api, type FullState } from '../api';
import { VoiceInput } from '../VoiceInput';

export function NotesPanel({ st, refresh }: { st: FullState; refresh: () => void }) {
  const [text, setText] = useState('');
  const add = async () => {
    if (!text.trim()) return;
    await api.addNote(text.trim());
    setText('');
    refresh();
  };
  return (
    <div className="panel">
      <h3>P3 · Notes about the scene</h3>
      <p className="muted">Your own notes (r13), kept alongside the scene graph.</p>
      <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. The armchair is a family heirloom — keep it." disabled={!st.graph} />
      <button onClick={add} disabled={!st.graph || !text.trim()}>Add note</button>
      <ul className="notes">
        {st.notes.map((n) => (
          <li key={n.id}>
            {n.text}
            <button className="link" onClick={async () => (await api.deleteNote(n.id), refresh())}>×</button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function AskPanel({ st, refresh }: { st: FullState; refresh: () => void }) {
  const [transcript, setTranscript] = useState('');
  const [busy, setBusy] = useState<'' | 'ask' | 'ideas'>('');
  const [err, setErr] = useState('');
  const go = async (kind: 'ask' | 'ideas') => {
    setBusy(kind);
    setErr('');
    try {
      if (kind === 'ask') await api.ask(transcript);
      else await api.ideas(transcript);
      setTranscript('');
      refresh();
    } catch (e) {
      setErr(String((e as Error).message));
    } finally {
      setBusy('');
    }
  };
  const lastRound = st.ideaRounds[st.ideaRounds.length - 1];
  return (
    <div className="panel">
      <h3>P4 / P5 · Ask about the room</h3>
      <VoiceInput transcript={transcript} onTranscript={setTranscript} disabled={!!busy || !st.graph} />
      <div className="row">
        <button className="primary" onClick={() => go('ask')} disabled={!transcript || !!busy || !st.graph}>
          {busy === 'ask' ? 'Answering…' : 'Answer (P4)'}
        </button>
        <button onClick={() => go('ideas')} disabled={!transcript || !!busy || !st.graph}>
          {busy === 'ideas' ? 'Thinking…' : lastRound ? 'Ideas — refine (P5)' : 'Ideas (P5)'}
        </button>
      </div>
      {err && <div className="error">{err}</div>}

      {st.pinnedIdea && (
        <div className="pinned">
          <b>Selected idea (r18)</b>
          <div>{st.pinnedIdea}</div>
        </div>
      )}

      {st.ideaRounds.length > 0 && <h4>Idea rounds (r17) — speak again to refine</h4>}
      {[...st.ideaRounds].reverse().map((r, i) => (
        <div key={r.id} className={`round ${i === 0 ? 'latest' : ''}`}>
          <div className="muted">“{r.request}”</div>
          <ul>
            {r.ideas.map((idea, k) => (
              <li key={k}>
                {idea}
                <button className={`link ${st.pinnedIdea === idea ? 'on' : ''}`} onClick={async () => (await api.pinIdea(idea), refresh())}>
                  {st.pinnedIdea === idea ? '★ selected' : '☆ select'}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}

      {st.qa.length > 0 && <h4>Answers (r16)</h4>}
      {[...st.qa].reverse().map((q) => (
        <div key={q.id} className="qa">
          <div className="muted">“{q.question}”</div>
          <div>{q.answer}</div>
        </div>
      ))}
    </div>
  );
}
