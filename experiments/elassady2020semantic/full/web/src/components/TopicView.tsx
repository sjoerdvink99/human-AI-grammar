// topic_view: the topic hierarchy and its documents (process 2: inspect topic associations)
import { useMemo } from 'react';
import type { DocumentDetail, Topic, TopicDocument, WorkspaceView } from '../../../shared/types';

interface Props {
  view: WorkspaceView;
  selectedTopic: string | null;
  topicDocs: TopicDocument[];
  selectedDoc: DocumentDetail | null;
  onSelectTopic: (id: string | null) => void;
  onSelectDocument: (id: string | null) => void;
}

export default function TopicView({ view, selectedTopic, topicDocs, selectedDoc, onSelectTopic, onSelectDocument }: Props) {
  const topics = view.topicHierarchy;
  // colour keywords by the top-level concept they belong to, so topics can be compared with concepts
  const conceptColor = useMemo(() => {
    const byId = new Map(view.conceptHierarchy.map((c) => [c.id, c]));
    const m = new Map<string, { color: string; name: string }>();
    for (const n of view.conceptHierarchy) {
      let r = n;
      while (r.parentId && byId.get(r.parentId)) r = byId.get(r.parentId)!;
      for (const w of n.words) m.set(w, { color: r.color, name: r.name });
    }
    return m;
  }, [view.conceptHierarchy]);

  const docCount = (t: Topic): number => t.docIds.length + topics.filter((x) => x.parentId === t.id).reduce((s, c) => s + docCount(c), 0);
  const maxCount = Math.max(1, ...topics.filter((t) => !t.parentId).map(docCount));

  const row = (t: Topic, depth: number) => {
    const kids = topics.filter((x) => x.parentId === t.id);
    const n = docCount(t);
    return (
      <div key={t.id}>
        <div
          className={`topic-row ${selectedTopic === t.id ? 'selected' : ''}`}
          style={{ paddingLeft: 8 + depth * 18 }}
          onClick={() => onSelectTopic(selectedTopic === t.id ? null : t.id)}
        >
          <div className="topic-head">
            <span className={`topic-label depth-${depth}`}>{t.label}</span>
            <span className="bar" title={`${n} documents`}>
              <span style={{ width: `${(100 * n) / maxCount}%` }} />
            </span>
            <span className="muted count">{n}</span>
          </div>
          <div className="chips small">
            {t.keywords.map((k) => {
              const c = conceptColor.get(k);
              return (
                <span
                  key={k}
                  className="chip kw"
                  style={c ? { borderColor: c.color, color: c.color } : undefined}
                  title={c ? `in concept ${c.name}` : 'not in any concept'}
                >
                  {k}
                </span>
              );
            })}
          </div>
        </div>
        {kids.map((k) => row(k, depth + 1))}
      </div>
    );
  };

  const highlight = (text: string) => {
    if (!selectedDoc) return text;
    const kws = selectedDoc.keywords.map((k) => k.word);
    const parts = text.split(/(\b[\w'-]+\b)/g);
    return parts.map((p, i) => {
      const lw = p.toLowerCase();
      const hit = kws.find((k) => lw === k || lw === `${k}s` || lw === k.replace(/y$/, 'ies'));
      if (!hit) return p;
      const c = conceptColor.get(hit);
      return (
        <mark key={i} style={c ? { background: `${c.color}33`, borderBottom: `2px solid ${c.color}` } : undefined}>
          {p}
        </mark>
      );
    });
  };

  const current = topics.find((t) => t.id === selectedTopic);

  return (
    <div className="topic-view">
      <div className="view-title">
        Topic view <span className="muted">· v{view.topicVersion} · keywords coloured by concept</span>
        {view.conceptsEditedSinceTopics && <span className="stale-note">concepts changed — click “Update TM”</span>}
      </div>
      <div className="topic-tree">{topics.filter((t) => !t.parentId).map((t) => row(t, 0))}</div>
      <div className="topic-docs">
        {!current && <div className="muted empty">Select a topic to see its documents.</div>}
        {current && !selectedDoc && (
          <>
            <div className="sub-title">
              {topicDocs.length} documents in <strong>{current.label}</strong>
            </div>
            <ul className="doc-list">
              {topicDocs.map((d) => (
                <li key={d.id} onClick={() => onSelectDocument(d.id)}>
                  <strong>{d.title}</strong>
                  <span className="muted"> — {d.snippet}…</span>
                </li>
              ))}
            </ul>
          </>
        )}
        {selectedDoc && (
          <div className="doc-detail">
            <button className="link" onClick={() => onSelectDocument(null)}>
              ← back to {current?.label ?? 'topic'}
            </button>
            <h3>{selectedDoc.title}</h3>
            <div className="chips small">
              {selectedDoc.keywords.map((k) => {
                const c = conceptColor.get(k.word);
                return (
                  <span key={k.word} className="chip kw" style={c ? { borderColor: c.color, color: c.color } : undefined} title={`TF-IDF ${k.score}${c ? ` · concept ${c.name}` : ''}`}>
                    {k.word}
                  </span>
                );
              })}
            </div>
            <p className="doc-text">{highlight(selectedDoc.text)}</p>
            <div className="muted small-note">Keywords of this document are ringed on the concept canvas.</div>
          </div>
        )}
      </div>
    </div>
  );
}
