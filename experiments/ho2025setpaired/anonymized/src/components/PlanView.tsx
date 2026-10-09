import type { Book, Question, ReadingMode, SessionPlan } from '../types';
import { planIsStale } from '../plan';

interface Props {
  book: Book;
  questions: Question[]; // r9
  plan: SessionPlan | null; // r15
  onSpecifyMode: (m: ReadingMode) => void; // P5 [human_1 specify] → [tool_1 assign]
  onModifyPlan: (p: SessionPlan) => void; // P6 [human_1 modify]
  onStart: () => void;
}

const MODES: { id: ReadingMode; title: string; text: string }[] = [
  { id: 'ai_led', title: '🔊 AI asks', text: 'The app reads each question aloud and your child taps an answer.' },
  { id: 'parent_led', title: '🧑 I ask', text: 'You read each question aloud yourself; the app prompts you and records your voice.' },
];

/** Processes 5 and 6: choose the reading mode, then adjust the assigned plan. */
export function PlanView({ book, questions, plan, onSpecifyMode, onModifyPlan, onStart }: Props) {
  const byId = (id: string) => questions.find((q) => q.id === id);
  const stale = plan && planIsStale(plan, questions);

  const update = (i: number, patch: Partial<SessionPlan['slots'][number]>) =>
    plan && onModifyPlan({ ...plan, slots: plan.slots.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const move = (i: number, dir: -1 | 1) => {
    if (!plan) return;
    const j = i + dir;
    if (j < 0 || j >= plan.slots.length) return;
    const slots = [...plan.slots];
    [slots[i], slots[j]] = [slots[j], slots[i]];
    onModifyPlan({ ...plan, slots });
  };

  return (
    <div className="plan">
      <h2>How do you want to read?</h2>
      <div className="modes">
        {MODES.map((m) => (
          <button key={m.id} className={`mode ${plan?.mode === m.id ? 'selected' : ''}`} onClick={() => onSpecifyMode(m.id)}>
            <strong>{m.title}</strong>
            <span>{m.text}</span>
          </button>
        ))}
      </div>

      {plan && (
        <>
          {stale && (
            <div className="warn">
              The questions changed since this plan was made.{' '}
              <button className="small" onClick={() => onSpecifyMode(plan.mode)}>Rebuild plan</button>
            </div>
          )}
          <h3>Reading plan</h3>
          <table className="plan-table">
            <thead>
              <tr><th>Ask</th><th>After page</th><th>Question</th><th>Order</th></tr>
            </thead>
            <tbody>
              {plan.slots.map((s, i) => {
                const q = byId(s.questionId);
                return (
                  <tr key={s.questionId} className={s.enabled ? '' : 'off'}>
                    <td><input type="checkbox" checked={s.enabled} onChange={(e) => update(i, { enabled: e.target.checked })} /></td>
                    <td>
                      <select value={s.page} onChange={(e) => update(i, { page: Number(e.target.value) })}>
                        {book.pages.map((_, p) => <option key={p} value={p}>{p + 1}</option>)}
                      </select>
                    </td>
                    <td>{q ? q.question : <em className="muted">(question removed)</em>}</td>
                    <td>
                      <button className="small" onClick={() => move(i, -1)} disabled={i === 0}>↑</button>
                      <button className="small" onClick={() => move(i, 1)} disabled={i === plan.slots.length - 1}>↓</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="actions">
            <button className="primary" onClick={onStart} disabled={!plan.slots.some((s) => s.enabled)}>
              Start reading →
            </button>
          </div>
        </>
      )}
    </div>
  );
}
