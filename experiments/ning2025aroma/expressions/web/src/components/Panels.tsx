import { useEffect, useRef } from 'react';
import type {
  AskResult, ClipResult, FollowupEvent, MemoryQueryResult, PlaybackState, RecipeKnowledge, SessionMemory,
} from '../../../shared/types';
import { fmt } from '../format';

// ------------------------------------------------------------ recipe_knowledge
export function RecipeTimeline({ knowledge, currentSegment, clipSegment }: {
  knowledge: RecipeKnowledge;
  currentSegment: number | null;
  clipSegment: number | null;
}) {
  const ref = useRef<HTMLOListElement>(null);
  useEffect(() => {
    ref.current?.querySelector('.current')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [currentSegment]);
  return (
    <section className="card timeline">
      <h3>Recipe knowledge <span className="tag">recipe_knowledge_1</span></h3>
      <ol ref={ref}>
        {knowledge.segments.map((s) => (
          <li key={s.id} className={`${s.id === currentSegment ? 'current' : ''} ${s.id === clipSegment ? 'clip' : ''}`}>
            <div className="seg-head"><b>{s.id}</b> <span className="ts">{fmt(s.start)}–{fmt(s.end)}</span>{s.id === currentSegment && <span className="you">you are here</span>}</div>
            {s.transcript && <div className="said">“{s.transcript}”</div>}
            {s.visual.length > 0 && <div className="shown">👁 {s.visual.join(' ')}</div>}
            {s.sound.length > 0 && <div className="heard">🔊 {s.sound.join(' · ')}</div>}
          </li>
        ))}
      </ol>
    </section>
  );
}

// ------------------------------------------------------------ session_memory
export function MemoryPanel({ memory }: { memory: SessionMemory | null }) {
  if (!memory) return null;
  return (
    <section className="card memory">
      <h3>Session memory <span className="tag">session_memory_{memory.version}</span></h3>
      {memory.events.length === 0 ? <p className="muted small">Nothing recorded yet.</p> : (
        <ul>
          {[...memory.events].reverse().map((e) => (
            <li key={e.id} className={`mem-${e.kind}`}>
              <span className="ts">{new Date(e.t).toLocaleTimeString()}</span> <span className="kind">{e.kind.replace('_', ' ')}</span> {e.text}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ------------------------------------------------------------ conversation
export type Turn =
  | { id: number; kind: 'ask'; input: string; pending: boolean; error?: string; result?: AskResult;
      versions: { text: string; followup?: string; event?: FollowupEvent }[]; followupPending?: boolean }
  | { id: number; kind: 'memory'; input: string; pending: boolean; error?: string; result?: MemoryQueryResult }
  | { id: number; kind: 'clip'; input: string; pending: boolean; error?: string; result?: ClipResult }
  | { id: number; kind: 'playback'; input: string; pending: false; error?: string; action?: string; state?: PlaybackState }
  | { id: number; kind: 'alert'; input: string; pending: false; error?: string };

const KIND_LABEL = { ask: 'Ask', memory: 'My session', clip: 'Show me', playback: 'Playback', alert: 'Alert' } as const;

export function Conversation({ turns, onSpeak }: { turns: Turn[]; onSpeak: (text: string) => void }) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [turns]);
  return (
    <section className="card conversation">
      <h3>Conversation</h3>
      {turns.length === 0 && <p className="muted small">Ask anything about the recipe. Answers are spoken aloud.</p>}
      {turns.map((t) => (
        <div key={t.id} className={`turn turn-${t.kind}`}>
          {t.kind !== 'alert' && <div className="you-said"><span className="kind">{KIND_LABEL[t.kind]}</span> {t.input}</div>}
          {t.pending && <div className="thinking">thinking…</div>}
          {t.error && <div className="error small">{t.error}</div>}
          {t.kind === 'alert' && <div className="alert">🔔 {t.input}</div>}
          {t.kind === 'ask' && t.result && (
            <>
              <div className="labels"><span className="tag">event_1: {t.result.event}</span></div>
              {t.versions.map((v, i) => (
                <div key={i} className={`answer ${i === t.versions.length - 1 ? 'latest' : 'old'}`}>
                  {v.followup && <div className="you-said small"><span className="kind">Follow up</span> {v.followup} <span className="tag">{v.event}</span></div>}
                  <div className="answer-text">
                    <span className="tag">answer_{i + 1}</span> {v.text}
                    <button className="link" onClick={() => onSpeak(v.text)} title="speak again">🔊</button>
                  </div>
                </div>
              ))}
              {t.followupPending && <div className="thinking">revising…</div>}
              <details>
                <summary className="small muted">grounding (retrieved_context_1, grounded_prompt_1)</summary>
                <p className="small">Segments: {t.result.retrieved_context.segments.map((s) => `${s.id} (${fmt(s.start)})`).join(', ') || 'none'} · memory events: {t.result.retrieved_context.memory.length}</p>
                <pre className="prompt">{t.result.grounded_prompt}</pre>
              </details>
            </>
          )}
          {t.kind === 'memory' && t.result && (
            <>
              <div className="answer latest"><div className="answer-text"><span className="tag">memory_answer_1</span> {t.result.memory_answer}
                <button className="link" onClick={() => onSpeak(t.result!.memory_answer)}>🔊</button></div></div>
              <details>
                <summary className="small muted">evidence (memory_evidence_1): {t.result.memory_evidence.length} events</summary>
                <ul className="small">{t.result.memory_evidence.map((e) => <li key={e.id}>{e.kind}: {e.text}</li>)}</ul>
              </details>
            </>
          )}
          {t.kind === 'clip' && t.result && (
            <div className="answer latest small">
              <span className="tag">clip_selection_1</span> segment {t.result.clip_selection.segment_id}, {fmt(t.result.clip_selection.start)}–{fmt(t.result.clip_selection.end)} — {t.result.clip_selection.reason}
            </div>
          )}
          {t.kind === 'playback' && (
            <div className="small">{t.action ? <>→ {t.action} <span className={`pstate pstate-${t.state}`}>{t.state}</span></> : null}</div>
          )}
        </div>
      ))}
      <div ref={end} />
    </section>
  );
}
