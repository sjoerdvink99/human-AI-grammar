// Chat (process 1), task (processes 5 and 6), datasets (process 2 start).
import { useEffect, useRef, useState } from 'react';
import type { ChatMessage, Dataflow, Dataset, SchemaCheck, Task, TaskSchema } from '../types';

export function ChatPanel({
  chat,
  busy,
  onSend,
  onProceed,
  canProceed,
}: {
  chat: ChatMessage[];
  busy?: string;
  onSend: (t: string) => void;
  onProceed: () => void;
  canProceed: boolean;
}) {
  const [text, setText] = useState('');
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chat.length, busy]);
  const last = chat[chat.length - 1];
  return (
    <section className="panel chat">
      <h3>Chat</h3>
      <div className="chat-log">
        {chat.map((m, i) => (
          <ChatBubble key={i} m={m} />
        ))}
        {busy && <div className="bubble assistant busy"><span className="spinner" /> {busy}</div>}
        {!busy && last?.kind === 'clarify' && canProceed && (
          <button className="link" onClick={onProceed}>
            Skip clarification and propose a dataflow anyway →
          </button>
        )}
        <div ref={end} />
      </div>
      <form
        className="chat-input"
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim() || busy) return;
          onSend(text.trim());
          setText('');
        }}
      >
        <textarea
          value={text}
          placeholder="e.g. Where are the tallest residential buildings in Manhattan, and how do they relate to 311 noise complaints?"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              (e.currentTarget.form as HTMLFormElement).requestSubmit();
            }
          }}
        />
        <button className="primary" disabled={!!busy || !text.trim()}>Send</button>
      </form>
    </section>
  );
}

function ChatBubble({ m }: { m: ChatMessage }) {
  if (m.kind === 'schema') {
    const { schema, check } = JSON.parse(m.text) as { schema: TaskSchema; check: SchemaCheck };
    return (
      <div className="bubble assistant schema">
        <div>
          Structured task — <span className={`pill ${check.status === 'valid' ? 'ok' : 'warn'}`}>{check.status}</span>
        </div>
        <SchemaTable schema={schema} check={check} />
      </div>
    );
  }
  return <div className={`bubble ${m.role} ${m.kind ?? ''}`}>{m.text}</div>;
}

export function SchemaTable({ schema, check }: { schema: TaskSchema; check: SchemaCheck | null }) {
  return (
    <table className="schema-table">
      <tbody>
        {Object.entries(schema).map(([k, v]) => (
          <tr key={k} className={check?.missing.includes(k) ? 'missing' : ''}>
            <th>{k.replace('_', ' ')}</th>
            <td>{Array.isArray(v) ? v.join('; ') || '—' : v || '—'}</td>
          </tr>
        ))}
        {check?.problems.map((p) => (
          <tr key={p} className="problem">
            <th>note</th>
            <td>{p}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function TaskPanel({
  task,
  taskSchema,
  schemaCheck,
  warnings,
  dataflow,
  candidateSubtasks,
  busy,
  onSave,
  onApply,
  onDismiss,
  onDismissWarnings,
}: {
  task: Task;
  taskSchema: TaskSchema | null;
  schemaCheck: SchemaCheck | null;
  warnings: string[];
  dataflow: Dataflow;
  candidateSubtasks: Record<string, string> | null;
  busy: Record<string, string>;
  onSave: (t: string) => void;
  onApply: (ids: string[]) => void;
  onDismiss: () => void;
  onDismissWarnings: () => void;
}) {
  const [draft, setDraft] = useState(task.text);
  useEffect(() => {
    setDraft(task.text);
  }, [task.text, task.version]);
  const dirty = draft.trim() !== task.text.trim();
  const changed = candidateSubtasks ? Object.entries(candidateSubtasks).filter(([id, s]) => dataflow.nodes.find((n) => n.id === id)?.subtask !== s) : [];
  return (
    <section className="panel task">
      <h3>
        Task <span className="muted small">v{task.version} · {task.origin === 'none' ? 'not set' : `by ${task.origin}`}</span>
        {(busy.p6 || busy.p2) && <span className="pill busy">{busy.p6 || busy.p2}</span>}
      </h3>
      <textarea className="task-text" value={draft} placeholder="The overall analytical task. Written by chat, inferred from your code, or typed here." onChange={(e) => setDraft(e.target.value)} />
      {dirty && (
        <div className="row">
          <button className="primary" disabled={!!busy.p5} onClick={() => onSave(draft.trim())}>
            Save task{dataflow.nodes.length ? ' & suggest subtasks' : ''}
          </button>
          <button onClick={() => setDraft(task.text)}>Cancel</button>
        </div>
      )}
      {busy.p5 && <div className="muted"><span className="spinner" /> {busy.p5}</div>}
      {warnings.length > 0 && (
        <div className="warnings">
          <div className="row"><b>Coherence check</b><span className="spacer" /><button className="link small" onClick={onDismissWarnings}>dismiss</button></div>
          <ul>{warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
        </div>
      )}
      {candidateSubtasks && (
        <div className="candidates">
          <div className="row">
            <b>Revised subtasks for the new task</b>
            <span className="spacer" />
            {changed.length > 0 && <button className="primary small" onClick={() => onApply(changed.map(([id]) => id))}>Apply all</button>}
            <button className="small" onClick={onDismiss}>Dismiss</button>
          </div>
          {changed.length === 0 && <div className="muted">All current subtasks already fit the task.</div>}
          {changed.map(([id, s]) => {
            const node = dataflow.nodes.find((n) => n.id === id);
            return (
              <div key={id} className="candidate-subtask">
                <div className="muted small">{id} · {node?.label}</div>
                <div className="old">{node?.subtask || '—'}</div>
                <div className="new">{s}</div>
                <button className="small" onClick={() => onApply([id])}>Apply</button>
              </div>
            );
          })}
        </div>
      )}
      {taskSchema && (
        <details>
          <summary>
            Structured task {schemaCheck && <span className={`pill ${schemaCheck.status === 'valid' ? 'ok' : 'warn'}`}>{schemaCheck.status}</span>}
          </summary>
          <SchemaTable schema={taskSchema} check={schemaCheck} />
        </details>
      )}
    </section>
  );
}

export function DatasetsPanel({
  datasets,
  busy,
  onUpload,
  onAdd,
}: {
  datasets: Dataset[];
  busy?: string;
  onUpload: (f: File) => void;
  onAdd: (name: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <details className="panel datasets" open={false}>
      <summary>
        <b>Datasets</b> <span className="muted small">({datasets.length})</span>
      </summary>
      <ul>
        {datasets.map((d) => (
          <li key={d.name} title={d.columns.join(', ')}>
            <span>
              {d.name} <span className="muted small">{d.rows} rows · {d.source}</span>
            </span>
            <button className="small" onClick={() => onAdd(d.name)}>+ node</button>
          </li>
        ))}
      </ul>
      <input ref={input} type="file" accept=".csv,.json" hidden onChange={(e) => e.target.files?.[0] && onUpload(e.target.files[0])} />
      <button onClick={() => input.current?.click()} disabled={!!busy}>{busy ?? 'Upload CSV / JSON…'}</button>
    </details>
  );
}
