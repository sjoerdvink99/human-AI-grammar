import { useState } from 'react';
import type { Book, Question, QuestionType } from '../types';
import { PageView } from './Scene';

interface Props {
  book: Book; // r5
  questionTypes: QuestionType[]; // r2
  selectedTypes: string[]; // r8
  questions: Question[]; // r9
  onEdit: (q: Question) => void; // P2 [human_1 modify]
  onRegenerate: (questionId: string) => Promise<void>; // P3
  onRetype: (types: string[]) => Promise<void>; // P4
  onContinue: () => void;
}

/** Processes 2, 3, 4: review and refine the generated questions next to the book. */
export function QuestionsView({ book, questionTypes, selectedTypes, questions, onEdit, onRegenerate, onRetype, onContinue }: Props) {
  // P4 [human_1 select]: draft of r8_2 until applied.
  const [draftTypes, setDraftTypes] = useState<string[] | null>(null);
  const [editing, setEditing] = useState<string | null>(null); // r10
  const [regenerating, setRegenerating] = useState<string | null>(null); // r11
  const [retyping, setRetyping] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const types = draftTypes ?? selectedTypes;
  const typesChanged = draftTypes !== null && [...draftTypes].sort().join() !== [...selectedTypes].sort().join();
  const typeName = (id: string) => questionTypes.find((t) => t.id === id)?.name ?? id;

  const toggle = (id: string) => setDraftTypes(types.includes(id) ? types.filter((t) => t !== id) : [...types, id]);

  async function applyTypes() {
    setRetyping(true);
    setError(null);
    try {
      await onRetype(types);
      setDraftTypes(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRetyping(false);
    }
  }

  async function regenerate(id: string) {
    setRegenerating(id);
    setError(null);
    try {
      await onRegenerate(id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRegenerating(null);
    }
  }

  return (
    <div className="questions-view">
      <div className="type-bar">
        <span className="muted">Question types (chosen by AI — click to change):</span>
        {questionTypes.map((t) => (
          <button key={t.id} title={t.description} className={`chip ${types.includes(t.id) ? 'on' : ''}`} onClick={() => toggle(t.id)} disabled={retyping}>
            {t.name}
          </button>
        ))}
        {typesChanged && (
          <>
            <button className="primary small" disabled={retyping || types.length === 0} onClick={applyTypes}>
              {retyping ? 'Updating questions…' : 'Update questions to these types'}
            </button>
            <button className="small" disabled={retyping} onClick={() => setDraftTypes(null)}>Cancel</button>
          </>
        )}
      </div>
      {error && <div className="error">{error}</div>}

      <div className="book-with-questions">
        {book.pages.map((p, i) => (
          <div key={i} className="page-row">
            <PageView page={p} index={i} />
            <div className="page-questions">
              {questions.filter((q) => q.page === i).map((q) =>
                editing === q.id ? (
                  <QuestionEditor key={q.id} q={q} book={book} types={selectedTypes} typeName={typeName}
                    onSave={(nq) => { onEdit(nq); setEditing(null); }} onCancel={() => setEditing(null)} />
                ) : (
                  <div key={q.id} className={`qcard ${regenerating === q.id ? 'loading' : ''}`}>
                    <span className="tag">{typeName(q.type)}</span>
                    <p className="qtext">{q.question}</p>
                    <ul className="choices">
                      {q.choices.map((c) => <li key={c} className={c === q.answer ? 'answer' : ''}>{c}</li>)}
                    </ul>
                    <div className="qactions">
                      <button className="small" onClick={() => setEditing(q.id)} disabled={!!regenerating || retyping}>Edit</button>
                      <button className="small" onClick={() => regenerate(q.id)} disabled={!!regenerating || retyping}>
                        {regenerating === q.id ? 'Regenerating…' : '↻ Regenerate'}
                      </button>
                    </div>
                  </div>
                ),
              )}
            </div>
          </div>
        ))}
      </div>
      <div className="actions">
        <button className="primary" onClick={onContinue} disabled={questions.length === 0}>Plan the reading session →</button>
      </div>
    </div>
  );
}

/** P2 [human_1 modify]: direct editing of one question. */
function QuestionEditor({ q, book, types, typeName, onSave, onCancel }: {
  q: Question; book: Book; types: string[]; typeName: (id: string) => string;
  onSave: (q: Question) => void; onCancel: () => void;
}) {
  const [d, setD] = useState<Question>(q);
  const valid = d.question.trim() && d.choices.every((c) => c.trim()) && new Set(d.choices.map((c) => c.trim())).size === 3;
  const answerIdx = Math.max(0, d.choices.indexOf(d.answer));
  const setChoice = (i: number, v: string) => {
    const choices = d.choices.map((c, j) => (j === i ? v : c));
    setD({ ...d, choices, answer: i === answerIdx ? v : d.answer });
  };
  return (
    <div className="qcard editing">
      <div className="form-row">
        <label>Type
          <select value={d.type} onChange={(e) => setD({ ...d, type: e.target.value })}>
            {[...new Set([...types, d.type])].map((t) => <option key={t} value={t}>{typeName(t)}</option>)}
          </select>
        </label>
        <label>After page
          <select value={d.page} onChange={(e) => setD({ ...d, page: Number(e.target.value) })}>
            {book.pages.map((_, i) => <option key={i} value={i}>{i + 1}</option>)}
          </select>
        </label>
      </div>
      <textarea rows={2} value={d.question} onChange={(e) => setD({ ...d, question: e.target.value })} />
      {d.choices.map((c, i) => (
        <label key={i} className="choice-edit">
          <input type="radio" name={`ans-${q.id}`} checked={i === answerIdx} onChange={() => setD({ ...d, answer: d.choices[i] })} title="Best answer" />
          <input type="text" value={c} onChange={(e) => setChoice(i, e.target.value)} />
        </label>
      ))}
      <div className="qactions">
        <button className="primary small" disabled={!valid}
          onClick={() => onSave({ ...d, question: d.question.trim(), choices: d.choices.map((c) => c.trim()), answer: d.choices[answerIdx].trim() })}>
          Save
        </button>
        <button className="small" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}
