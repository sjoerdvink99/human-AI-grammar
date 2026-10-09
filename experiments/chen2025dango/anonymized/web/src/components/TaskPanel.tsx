// Process 2 (clarify loop) and the entry to Process 3 (generate).
import { useEffect, useState } from 'react';
import type { Answer, Question } from '../types';
import { ErrorBox, Panel, Spinner } from './common';

export function TaskPanel(props: {
  task: string; setTask: (s: string) => void;
  context: string; setContext: (s: string) => void;
  questions: Question[] | null; busy: string | null; error: string | null;
  onAsk: () => void; onCompose: (answers: Answer[]) => void; onDismiss: () => void; onGenerate: () => void; canRun: boolean;
}) {
  const { task, setTask, context, setContext, questions, busy } = props;
  const [answers, setAnswers] = useState<Record<string, string>>({});
  useEffect(() => setAnswers({}), [questions]);
  const answered = (questions || []).filter((q) => answers[q.id]?.trim());
  return (
    <Panel title="Task" tag="r4 · r5">
      <label className="label">What should the data be turned into? <span className="tag">r4</span></label>
      <textarea rows={4} value={task} onChange={(e) => setTask(e.target.value)}
        placeholder="e.g. Total revenue per customer region per month in 2024, only completed orders, sorted by month." />
      <label className="label">Context notes <span className="tag">r5</span></label>
      <textarea rows={5} value={context} onChange={(e) => setContext(e.target.value)}
        placeholder="Anything the assistant should know: meaning of columns, business rules… Clarification answers are added here." />

      <div className="row gap">
        <button className="ghost" onClick={props.onAsk} disabled={!props.canRun || !!busy}>Ask clarifying questions</button>
        <button onClick={props.onGenerate} disabled={!props.canRun || !!busy}>Generate code →</button>
      </div>
      {!props.canRun && <p className="muted small">Load at least one table and describe the task.</p>}
      {busy === 'questions' && <Spinner label="Looking for ambiguities…" />}
      <ErrorBox error={props.error} />

      {questions && (
        <div className="clarify">
          <div className="label">Clarifying questions <span className="tag">P2 · r6* → r7*</span></div>
          {questions.length === 0 && <p className="muted">No open ambiguities found. You can generate code.</p>}
          {questions.map((q) => (
            <div key={q.id} className="question">
              <div>{q.question}</div>
              <div className="options">
                {q.options.map((o) => (
                  <button key={o} className={answers[q.id] === o ? 'chip on' : 'chip'} onClick={() => setAnswers({ ...answers, [q.id]: o })}>{o}</button>
                ))}
              </div>
              <input placeholder="or type an answer" value={answers[q.id] && !q.options.includes(answers[q.id]) ? answers[q.id] : ''}
                onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })} />
            </div>
          ))}
          <div className="row gap">
            {questions.length > 0 && <button disabled={!answered.length}
              onClick={() => props.onCompose(answered.map((q) => ({ id: q.id, question: q.question, answer: answers[q.id] })))}>
              Add {answered.length} answer{answered.length === 1 ? '' : 's'} to context
            </button>}
            <button className="ghost" onClick={props.onDismiss}>Close</button>
          </div>
        </div>
      )}
    </Panel>
  );
}
