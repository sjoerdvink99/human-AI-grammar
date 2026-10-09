import { useMemo, useState } from 'react';
import { api, timeAgo, type Comment, type Project, type Run } from './api.ts';

/** comments: artifact graph — rendered as top-level comments with reply threads. Hosts process 2. */
export function CommentTree({ project, run, onComments }: { project: Project; run: Run; onComments: (c: Comment[]) => void }) {
  const comments = run.comments ?? [];
  const [sort, setSort] = useState<'top' | 'new'>('top');
  const [selectedId, setSelectedId] = useState<string | null>(null); // selected_comment
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const roots = useMemo(() => {
    const r = comments.filter((c) => !c.parentId);
    return sort === 'top' ? [...r].sort((a, b) => b.likes - a.likes || +(b.origin === 'custom_persona') - +(a.origin === 'custom_persona')) : [...r].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [comments, sort]);
  const replies = (id: string) => comments.filter((c) => c.parentId === id).sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  return (
    <div className="comment-section">
      <div className="comments-header">
        <h2>{comments.length} Comments</h2>
        <div className="sort">
          <button className={sort === 'top' ? 'active' : ''} onClick={() => setSort('top')}>Top</button>
          <button className={sort === 'new' ? 'active' : ''} onClick={() => setSort('new')}>Newest</button>
        </div>
      </div>
      {roots.map((c) => {
        const rs = replies(c.id);
        const open = expanded[c.id] ?? rs.some((r) => r.isCreator);
        return (
          <div key={c.id} className="thread">
            <CommentItem c={c} project={project} run={run} selected={selectedId === c.id} onSelect={setSelectedId} onComments={(cs) => { onComments(cs); setExpanded({ ...expanded, [c.id]: true }); }} />
            {rs.length > 0 && (
              <button className="toggle-replies" onClick={() => setExpanded({ ...expanded, [c.id]: !open })}>
                {open ? '▲' : '▼'} {rs.length} {rs.length === 1 ? 'reply' : 'replies'}
              </button>
            )}
            {open && (
              <div className="replies">
                {rs.map((r) => (
                  <CommentItem key={r.id} c={r} project={project} run={run} selected={selectedId === r.id} onSelect={setSelectedId} onComments={onComments} />
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function CommentItem({
  c, project, run, selected, onSelect, onComments,
}: {
  c: Comment; project: Project; run: Run; selected: boolean;
  onSelect: (id: string | null) => void; onComments: (c: Comment[]) => void;
}) {
  const [text, setText] = useState(''); // user_reply
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const persona = run.personas_snapshot?.find((p) => p.id === c.personaId);

  async function send() {
    if (!text.trim()) return;
    setBusy(true);
    setError('');
    try {
      const out = await api.reply(project.id, run.id, c.id, text); // model_5 generate → tool_3 compose
      onComments(out.comments);
      setText('');
      onSelect(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`comment ${selected ? 'selected' : ''} ${c.isCreator ? 'is-creator' : ''} origin-${c.origin}`}>
      <div className="avatar" style={{ background: c.isCreator ? undefined : colorFor(c.author) }}>{c.author[0]?.toUpperCase()}</div>
      <div className="comment-body">
        <div className="comment-meta">
          <span className={`author ${c.isCreator ? 'creator-badge' : ''}`} title={persona?.description}>@{c.author}</span>
          <span className="muted small">{timeAgo(c.createdAt)}</span>
          {c.origin === 'custom_persona' && <span className="tag-custom">custom viewer</span>}
        </div>
        <div className="comment-text">{c.text}</div>
        <div className="comment-actions">
          <span className="muted small">👍 {c.likes || ''}</span>
          <span className="muted small">👎</span>
          {/* human select: pick the comment to answer */}
          <button className="link" onClick={() => onSelect(selected ? null : c.id)}>Reply</button>
          {persona && (
            <details className="persona-peek">
              <summary className="muted small">who is this?</summary>
              <div className="small">{persona.description}</div>
            </details>
          )}
        </div>
        {selected && (
          // human specify: the creator's reply
          <div className="reply-box">
            <textarea
              autoFocus
              rows={2}
              value={text}
              placeholder={`Reply to @${c.author} as ${run.video_metadata.channel || 'the creator'}…`}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) send();
              }}
              disabled={busy}
            />
            <div className="reply-actions">
              {busy && <span className="muted small"><span className="spinner" /> @{c.isCreator ? 'the thread starter' : c.author} is typing…</span>}
              {error && <span className="error small">{error}</span>}
              <button className="ghost" onClick={() => onSelect(null)} disabled={busy}>Cancel</button>
              <button className="primary" onClick={send} disabled={busy || !text.trim()}>Reply</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function colorFor(name: string) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return `hsl(${h} 55% 45%)`;
}
