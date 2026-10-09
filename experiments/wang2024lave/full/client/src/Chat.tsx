import { Fragment, ReactNode, useEffect, useRef, useState } from 'react';
import { api, AppState, ChatMessage, Video } from './api';

interface Props {
  state: AppState;
  act: (p: Promise<AppState>) => Promise<void>;
}

type PlanMsg = Extract<ChatMessage, { kind: 'plan' }>;

/** Processes 3–9 from the user's side: the agent chat. */
export default function Chat({ state, act }: Props) {
  const { history, busy } = state.agent;
  const [text, setText] = useState(''); // editing_command_1
  const [revising, setRevising] = useState(false);
  const [revision, setRevision] = useState(''); // plan_revision_1
  const bottom = useRef<HTMLDivElement>(null);
  const videos = new Map(state.videos.map((v) => [v.id, v]));

  useEffect(() => bottom.current?.scrollIntoView({ behavior: 'smooth' }), [history.length, busy]);

  const activePlan = [...history].reverse().find((m): m is PlanMsg => m.kind === 'plan');
  const live = activePlan && (activePlan.status === 'proposed' || activePlan.status === 'accepted') ? activePlan : undefined;
  const awaiting = live?.status === 'accepted' ? live.actions.find((a) => a.status === 'awaiting') : undefined;

  const send = () => {
    if (!text.trim() || busy) return;
    act(api.post('/api/agent/command', { text }));
    setText('');
  };
  const sendRevision = () => {
    if (!revision.trim()) return;
    act(api.post('/api/agent/revise', { text: revision }));
    setRevision('');
    setRevising(false);
  };

  return (
    <section className="panel chat">
      <div className="panel-head">
        <h2>Assistant</h2>
        <div className="spacer" />
        {history.length > 0 && (
          <button className="link" disabled={!!busy} onClick={() => act(api.post('/api/agent/clear'))}>
            Clear chat
          </button>
        )}
      </div>

      <div className="messages">
        {!history.length && (
          <div className="empty">
            <p>Tell the assistant what you want to make. For example:</p>
            <ul>
              <li>“Give me an overview of my footage”</li>
              <li>“Brainstorm ideas for a travel vlog”</li>
              <li>“Find videos with dogs at the beach”</li>
              <li>“Put the timeline clips into a story that ends at sunset”</li>
            </ul>
            <p className="muted">
              The assistant proposes a plan. You approve each action before it runs.
            </p>
          </div>
        )}
        {history.map((m) => (
          <Message key={m.id} m={m} videos={videos} isLive={m === live} />
        ))}
        {busy && (
          <div className="msg agent busy">
            <span className="spinner" /> {busy}
          </div>
        )}

        {/* Process 3: accept / revise / abandon a proposed plan */}
        {!busy && live?.status === 'proposed' && (
          <div className="decision">
            {live.actions.length ? (
              <>
                <button className="primary" onClick={() => act(api.post('/api/agent/accept'))}>
                  Accept plan
                </button>
                <button onClick={() => setRevising((r) => !r)}>Revise…</button>
                <button onClick={() => act(api.post('/api/agent/abandon'))}>Abandon</button>
              </>
            ) : (
              <button onClick={() => act(api.post('/api/agent/accept'))}>OK</button>
            )}
          </div>
        )}

        {/* Process 4: approve the next action individually */}
        {!busy && awaiting && (
          <div className="next-action">
            <div className="label">Next action</div>
            <div className="action-text">{awaiting.action}</div>
            {awaiting.context && <div className="muted small">{awaiting.context}</div>}
            <div className="decision">
              <button className="primary" onClick={() => act(api.post('/api/agent/approve'))}>
                Approve
              </button>
              <button onClick={() => setRevising((r) => !r)}>Revise…</button>
              <button onClick={() => act(api.post('/api/agent/cancel'))}>Cancel plan</button>
            </div>
          </div>
        )}

        {!busy && live && revising && (
          <div className="revise-box">
            <textarea
              autoFocus
              placeholder="What should change in the plan?"
              value={revision}
              onChange={(e) => setRevision(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && (e.preventDefault(), sendRevision())}
            />
            <button className="primary" onClick={sendRevision} disabled={!revision.trim()}>
              Request revision
            </button>
          </div>
        )}
        <div ref={bottom} />
      </div>

      <div className="composer">
        <textarea
          placeholder={busy ? 'Assistant is working…' : 'Describe an editing goal or command…'}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && (e.preventDefault(), send())}
        />
        <button className="primary" onClick={send} disabled={!text.trim() || !!busy}>
          Send
        </button>
      </div>
    </section>
  );
}

function Message({ m, videos, isLive }: { m: ChatMessage; videos: Map<number, Video>; isLive: boolean }) {
  switch (m.kind) {
    case 'user':
      return <div className="msg user">{m.text}</div>;
    case 'revision':
      return (
        <div className="msg user">
          <span className="tag">Revision</span> {m.text}
        </div>
      );
    case 'error':
      return <div className="msg error">⚠ {m.text}</div>;
    case 'plan':
      return (
        <div className={`msg agent plan ${isLive ? 'live' : 'past'}`}>
          {m.reply && <p>{m.reply}</p>}
          {m.goal && (
            <p>
              <span className="tag">Goal</span> {m.goal}
            </p>
          )}
          {m.actions.length > 0 && (
            <ol className="actions">
              {m.actions.map((a, i) => (
                <li key={i} className={`act-${a.status}`}>
                  <span className="act-status">{statusIcon(a.status)}</span>
                  <span>
                    {a.action}
                    {a.context && <span className="muted small"> — {a.context}</span>}
                    {a.functionCall && (
                      <code className="fc">
                        {a.functionCall.name}({Object.entries(a.functionCall.arguments).map(([k, v]) => `${k}: "${v}"`).join(', ')})
                      </code>
                    )}
                  </span>
                </li>
              ))}
            </ol>
          )}
          <div className="plan-status">{planStatusText(m.status)}</div>
        </div>
      );
    case 'result':
      return <Result r={m.result} videos={videos} />;
  }
}

function Result({ r, videos }: { r: Extract<ChatMessage, { kind: 'result' }>['result']; videos: Map<number, Video> }) {
  const chip = (id: number) => (
    <span key={id} className="chip" title={videos.get(id)?.summary}>
      #{id} {videos.get(id)?.title ?? '(deleted)'}
    </span>
  );
  switch (r.fn) {
    case 'overview':
      return (
        <div className="msg agent result">
          <div className="result-head">Footage overview</div>
          <Markdown text={r.text} />
        </div>
      );
    case 'brainstorm':
      return (
        <div className="msg agent result">
          <div className="result-head">Video ideas</div>
          {r.ideas.map((idea, i) => (
            <div key={i} className="idea">
              <b>{idea.title}</b>
              <p>{idea.description}</p>
              <div className="chips">{idea.videoIds.map(chip)}</div>
              <p className="muted small">Why: {idea.rationale}</p>
            </div>
          ))}
        </div>
      );
    case 'retrieve':
      return (
        <div className="msg agent result">
          <div className="result-head">Retrieval: “{r.query}”</div>
          <p>{r.text}</p>
          <ol className="ranked">
            {r.ranked.slice(0, 8).map((x) => (
              <li key={x.id}>
                {chip(x.id)} <span className="muted small">{Math.max(0, (1 - x.distance) * 100).toFixed(0)}%</span>
              </li>
            ))}
          </ol>
        </div>
      );
    case 'storyboard':
      return (
        <div className="msg agent result">
          <div className="result-head">Storyboard</div>
          {r.narrative && <p>{r.narrative}</p>}
          <ol className="scenes">
            {r.scenes.map((s) => (
              <li key={s.videoId}>
                {chip(s.videoId)}
                <div>{s.description}</div>
              </li>
            ))}
          </ol>
          <p className="muted small">{r.text}</p>
        </div>
      );
  }
}

const statusIcon = (s: string) =>
  ({ pending: '○', awaiting: '◔', running: '◐', done: '●', failed: '✕', cancelled: '–' })[s] ?? '○';

const planStatusText = (s: PlanMsg['status']) =>
  ({
    proposed: 'Proposed: accept, revise or abandon',
    accepted: 'In progress',
    superseded: 'Replaced by a newer plan',
    abandoned: 'Abandoned',
    completed: 'Completed',
    cancelled: 'Cancelled',
  })[s];

/** Minimal Markdown: headings, bullet/numbered lists, bold, inline code. */
function Markdown({ text }: { text: string }) {
  const inline = (s: string): ReactNode[] =>
    s.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, i) =>
      part.startsWith('**') ? <b key={i}>{part.slice(2, -2)}</b> : part.startsWith('`') ? <code key={i}>{part.slice(1, -1)}</code> : <Fragment key={i}>{part}</Fragment>,
    );
  const blocks: ReactNode[] = [];
  let list: ReactNode[] = [];
  const flush = () => {
    if (list.length) blocks.push(<ul key={blocks.length}>{list}</ul>);
    list = [];
  };
  text.split('\n').forEach((line, i) => {
    const t = line.trim();
    const h = t.match(/^#{1,6}\s+(.*)/);
    const li = t.match(/^(?:[-*]|\d+\.)\s+(.*)/);
    if (h) {
      flush();
      blocks.push(<h4 key={`h${i}`}>{inline(h[1])}</h4>);
    } else if (li) list.push(<li key={i}>{inline(li[1])}</li>);
    else if (t) {
      flush();
      blocks.push(<p key={`p${i}`}>{inline(t)}</p>);
    } else flush();
  });
  flush();
  return <div className="md">{blocks}</div>;
}
