// Process 11: human specify r26 (question) → model generate r27 (answer) from r8 + r16 + r26.
import { useState } from 'react';
import { api, useAction } from '../lib/api.ts';
import { usePlan } from '../state.ts';

export function AskPanel({ stepTitle, code }: { stepTitle: string; code: string }) {
  const { state } = usePlan();
  const { busy, error, run } = useAction();
  const [r26, setR26] = useState('');
  const [answers, setAnswers] = useState<{ q: string; a: string }[]>([]);
  const ask = () =>
    run('Answering', async () => {
      const a = await api<string>('ask', { graph: state.r8, title: stepTitle, r16: code, r26 });
      setAnswers((xs) => [{ q: r26, a }, ...xs]);
      setR26('');
    });
  return (
    <>
      <h3>Ask about this step <span className="id">r26 → r27</span></h3>
      <div className="row">
        <input className="grow" placeholder="e.g. Why is there a CTE here? Does this handle nulls?" value={r26} onChange={(e) => setR26(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && r26.trim() && !busy && ask()} />
        <button disabled={!r26.trim() || !!busy} onClick={ask}>Ask</button>
      </div>
      {busy && <div className="loading">{busy}…</div>}
      {error && <div className="error">{error}</div>}
      {answers.map((x, i) => (
        <div key={i} className="qa">
          <div className="q">{x.q}</div>
          <div className="a">{x.a}</div>
        </div>
      ))}
    </>
  );
}
