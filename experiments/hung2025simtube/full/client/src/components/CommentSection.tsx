import { useState } from 'react';
import type { CommentNode, Project } from '../../../shared/types.ts';
import { api } from '../api.ts';

const COLORS = ['#e57373', '#64b5f6', '#81c784', '#ffb74d', '#ba68c8', '#4db6ac', '#f06292', '#a1887f', '#7986cb', '#4dd0e1'];
function colorFor(s: string) {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0;
  return COLORS[Math.abs(h) % COLORS.length];
}

function timeAgo(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

export function Avatar({ name, creator }: { name: string; creator?: boolean }) {
  return <span className={`avatar ${creator ? 'creator' : ''}`} style={creator ? undefined : { background: colorFor(name) }}>{name.replace(/^@/, '').slice(0, 1).toUpperCase()}</span>;
}

interface Pending { threadId: string; text: string; author: string }

/**
 * Process 2 — Thread Expansion.
 * human select: click "Reply" on a viewer comment (selected_comment).
 * human specify: write the reply (user_reply).
 * model_5 generate~ + tool_3 compose happen on the server; the exchange is appended to the thread.
 * The loop repeats as long as the creator keeps replying.
 */
export function CommentSection({ project, onUpdate }: { project: Project; onUpdate: (p: Project) => void }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState<Pending | null>(null);
  const [error, setError] = useState('');
  const creator = project.video_metadata.channelName;

  async function send(c: CommentNode, threadId: string) {
    const text = draft.trim();
    if (!text) return;
    setPending({ threadId, text, author: c.author });
    setSelectedId(null);
    setDraft('');
    setError('');
    try {
      onUpdate(await api.reply(project.id, c.id, text));
    } catch (e) {
      setError((e as Error).message);
      setDraft(text);
      setSelectedId(c.id);
    } finally {
      setPending(null);
    }
  }

  function renderComment(c: CommentNode, threadId: string, isReply: boolean) {
    const selected = selectedId === c.id;
    return (
      <div className={`comment ${isReply ? 'reply' : ''} ${selected ? 'selected' : ''} ${c.isCreator ? 'by-creator' : ''}`} key={c.id}>
        <Avatar name={c.author} creator={c.isCreator} />
        <div className="comment-body">
          <div className="comment-meta">
            <span className={`author ${c.isCreator ? 'creator-tag' : ''}`}>@{c.author}</span>
            {c.isCustomPersona && <span className="badge persona">your persona</span>}
            {!c.isCreator && c.persona && <span className="persona-info" title={c.persona}>ⓘ<span className="persona-pop">{c.persona}</span></span>}
            <span className="muted small">{timeAgo(c.createdAt)}</span>
          </div>
          <p className="comment-text">{c.text}</p>
          {!c.isCreator && (
            <button className="link" disabled={!!pending} onClick={() => { setSelectedId(selected ? null : c.id); setDraft(selected ? '' : ''); setError(''); }}>
              {selected ? 'Cancel' : 'Reply'}
            </button>
          )}
          {selected && (
            <form className="reply-box" onSubmit={(e) => { e.preventDefault(); send(c, threadId); }}>
              <Avatar name={creator} creator />
              <textarea
                autoFocus
                rows={2}
                placeholder={`Reply to @${c.author} as ${creator}…`}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) send(c, threadId); }}
              />
              <button className="primary small" disabled={!draft.trim()}>Reply</button>
            </form>
          )}
          {error && selected && <p className="error small">{error}</p>}
        </div>
      </div>
    );
  }

  return (
    <div className="comment-list">
      {project.comments!.map((root) => (
        <div className="thread" key={root.id}>
          {renderComment(root, root.id, false)}
          {(root.replies.length > 0 || pending?.threadId === root.id) && (
            <div className="replies">
              {root.replies.map((r) => renderComment(r, root.id, true))}
              {pending?.threadId === root.id && (
                <>
                  <div className="comment reply by-creator">
                    <Avatar name={creator} creator />
                    <div className="comment-body">
                      <div className="comment-meta"><span className="author creator-tag">@{creator}</span><span className="muted small">just now</span></div>
                      <p className="comment-text">{pending.text}</p>
                    </div>
                  </div>
                  <div className="comment reply typing">
                    <Avatar name={pending.author} />
                    <div className="comment-body"><span className="muted">@{pending.author} is writing a reply<span className="dots" /></span></div>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
