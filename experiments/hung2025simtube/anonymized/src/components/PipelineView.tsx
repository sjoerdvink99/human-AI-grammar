// Process 1 inspector: stage status and every intermediate representation r5–r19.
import { useState } from 'react';
import type { Project } from '../../shared/types.ts';
import { fmtTime } from '../lib/api.ts';

type Tab = 'stages' | 'segments' | 'transcript' | 'topics' | 'comments' | 'questions';

export function PipelineView({ p, onSeek }: { p: Project; onSeek: (s: number) => void }) {
  const [tab, setTab] = useState<Tab>('stages');
  const relevant = new Set(p.relevantCommentIds ?? []);
  const tabs: [Tab, string][] = [
    ['stages', 'Stages'],
    ['segments', `Segments (r8/r9)`],
    ['transcript', 'Transcript (r7)'],
    ['topics', 'Summary & topics (r10/r11)'],
    ['comments', 'Comments (r4/r14/r15)'],
    ['questions', 'Questions (r16–r19)'],
  ];
  return (
    <div className="pipeline">
      <nav className="tabs">
        {tabs.map(([k, l]) => (
          <button key={k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>
            {l}
          </button>
        ))}
      </nav>
      <div className="tab-body">
        {tab === 'stages' && (
          <ol className="stages">
            {p.stages.map((s) => (
              <li key={s.key} className={s.status}>
                <span className="dot" />
                <code>[{s.actor}]</code> {s.label}
                <span className="detail">
                  {s.status === 'running' ? 'running…' : s.detail}
                  {s.ms != null && s.status !== 'running' ? ` · ${(s.ms / 1000).toFixed(1)}s` : ''}
                </span>
              </li>
            ))}
          </ol>
        )}
        {tab === 'segments' && (
          <div className="segments">
            {(p.segments ?? p.frames.map((f) => ({ index: f.index, start: f.time, end: f.time, frame: f, speech: '', description: undefined }))).map((s) => (
              <figure key={s.index} onClick={() => onSeek(s.start)}>
                <img src={s.frame.file} alt={`keyframe ${s.index}`} />
                <figcaption>
                  <b>
                    {fmtTime(s.start)}–{fmtTime(s.end)}
                  </b>
                  {s.description ? <p>{s.description}</p> : <p className="muted">not described yet</p>}
                  {s.speech && <p className="speech">“{s.speech}”</p>}
                </figcaption>
              </figure>
            ))}
          </div>
        )}
        {tab === 'transcript' &&
          (p.transcript ? (
            <div className="transcript">
              <p className="muted">source: {p.transcript.source}</p>
              {p.transcript.segments.map((s, i) => (
                <p key={i}>
                  <button className="ts" onClick={() => onSeek(s.start)}>
                    {fmtTime(s.start)}
                  </button>{' '}
                  {s.text}
                </p>
              ))}
              {!p.transcript.segments.length && <p className="muted">No speech found.</p>}
            </div>
          ) : (
            <p className="muted">Not transcribed yet.</p>
          ))}
        {tab === 'topics' &&
          (p.summary ? (
            <div>
              <p>{p.summary}</p>
              <ol>{p.topics?.map((t) => <li key={t}>{t}</li>)}</ol>
              {p.summaryVector && (
                <p className="muted">
                  summary vector (r12): [{p.summaryVector.map((x) => x.toFixed(2)).join(', ')}]
                </p>
              )}
            </div>
          ) : (
            <p className="muted">Not summarized yet.</p>
          ))}
        {tab === 'comments' && (
          <table className="comment-table">
            <thead>
              <tr>
                <th>relevance (r14)</th>
                <th>comment (r4)</th>
                <th>kept (r15)</th>
              </tr>
            </thead>
            <tbody>
              {[...p.comments]
                .sort((a, b) => (p.relevance?.[b.id] ?? -1) - (p.relevance?.[a.id] ?? -1))
                .map((c) => {
                  const score = p.relevance?.[c.id];
                  return (
                    <tr key={c.id} className={relevant.has(c.id) ? 'kept' : ''}>
                      <td>
                        {score != null ? (
                          <div className="bar" title={score.toFixed(3)}>
                            <div style={{ width: `${Math.max(0, score) * 100}%` }} />
                            <span>{score.toFixed(2)}</span>
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>
                        <span className="author">{c.author}</span> {c.text}
                      </td>
                      <td>{relevant.has(c.id) ? '✓' : ''}</td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        )}
        {tab === 'questions' &&
          (p.questions?.length ? (
            <ol className="questions">
              {p.questions.map((q) => (
                <li key={q.id}>
                  <b>{q.question}</b>
                  <div className="muted">topics (r17): {q.topics.join(' | ') || '—'}</div>
                  <div className="muted">comments (r18): {q.commentIds.join(', ') || '—'}</div>
                  {q.answer && <p>{q.answer}</p>}
                </li>
              ))}
            </ol>
          ) : (
            <p className="muted">No questions yet.</p>
          ))}
      </div>
    </div>
  );
}
