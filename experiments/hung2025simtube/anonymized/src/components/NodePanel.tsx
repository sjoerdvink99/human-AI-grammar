// Process 2: the selected node (r21) and the follow-up field (r22 human specify).
import { useState } from 'react';
import type { Comment, GraphNode } from '../../shared/types.ts';
import { TimedText } from './TimedText.tsx';

export function NodePanel({
  node,
  comments,
  onSeek,
  onFollowUp,
  busy,
}: {
  node: GraphNode;
  comments: Comment[];
  onSeek: (sec: number) => void;
  onFollowUp: (text: string) => Promise<void>;
  busy: boolean;
}) {
  const [text, setText] = useState('');
  const linked = node.commentIds.map((id) => comments.find((c) => c.id === id)).filter((c): c is Comment => !!c);
  const kindLabel = { video: 'Video', question: node.origin === 'ask' ? 'Your question' : 'Viewer question', followup: 'Follow-up' }[node.kind];

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    await onFollowUp(text.trim());
    setText('');
  }

  return (
    <aside className="panel node-panel">
      <div className={`kind ${node.kind}`}>{kindLabel}</div>
      <h3>{node.label}</h3>
      <p className="answer">
        <TimedText text={node.body} onSeek={onSeek} />
      </p>
      {node.topics.length > 0 && (
        <div className="section">
          <h4>Related topics</h4>
          <ul className="chips">
            {node.topics.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </div>
      )}
      {linked.length > 0 && (
        <div className="section">
          <h4>What viewers said</h4>
          <ul className="comments">
            {linked.map((c) => (
              <li key={c.id}>
                <span className="author">{c.author}</span> {c.text} {c.likes > 0 && <span className="likes">♥ {c.likes}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
      <form className="followup" onSubmit={submit}>
        <label htmlFor="followup">Ask a follow-up about this node</label>
        <textarea id="followup" rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. Can you explain this step in simpler terms?" disabled={busy} />
        <button className="primary" disabled={busy || !text.trim()}>
          {busy ? 'Answering…' : 'Ask follow-up'}
        </button>
      </form>
    </aside>
  );
}
