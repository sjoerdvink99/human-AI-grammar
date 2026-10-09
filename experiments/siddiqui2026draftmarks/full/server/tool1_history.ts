// Process 1, [tool_1 extract]: draft_2 (Lexical editor state) + prompt_1 + ai_output_1 -> editor_history_1
// Deterministic provenance tracker over the Lexical-serialized editor state.
import type { DocumentRecord, EditorHistory, HistoryEdge, HistoryNode, Passage, Snapshot } from '../shared/types.js';

export const PROVENANCE_TYPE = 'provenance-text';

interface LexNode {
  type: string;
  text?: string;
  children?: LexNode[];
  interactionId?: string;
  outputId?: string;
}

/** Walks the editor state; returns per-paragraph text and AI passages (grouped per interaction). */
export function readEditorState(state: unknown): { paragraphs: string[]; passages: Passage[] } {
  const root = (state as { root?: LexNode } | null)?.root;
  const paragraphs: string[] = [];
  const pieces: Passage[] = [];
  for (const [pi, block] of (root?.children ?? []).entries()) {
    let text = '';
    const walk = (n: LexNode) => {
      if (n.type === 'linebreak') text += '\n';
      else if (n.type === 'tab') text += '\t';
      else if (typeof n.text === 'string') {
        const start = text.length;
        text += n.text;
        if (n.type === PROVENANCE_TYPE && n.interactionId && n.outputId) {
          const prev = pieces[pieces.length - 1];
          // adjacent nodes of the same interaction (e.g. split by formatting) form one piece
          if (prev && prev.paragraph === pi && prev.interactionId === n.interactionId && prev.end === start) {
            prev.end = text.length;
            prev.text += n.text;
          } else {
            pieces.push({ interactionId: n.interactionId, outputId: n.outputId, text: n.text, paragraph: pi, start, end: text.length });
          }
        }
      }
      n.children?.forEach(walk);
    };
    walk(block);
    paragraphs.push(text);
  }
  return { paragraphs, passages: pieces };
}

/** 0..1 share of words that differ between the original AI output and the current passage. */
export function changedShare(original: string, current: string): number {
  const a = original.split(/\s+/).filter(Boolean);
  const b = current.split(/\s+/).filter(Boolean);
  if (!a.length && !b.length) return 0;
  const dp: number[] = new Array(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    let prev = 0;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = a[i - 1] === b[j - 1] ? prev + 1 : Math.max(dp[j], dp[j - 1]);
      prev = tmp;
    }
  }
  return Math.round((1 - (2 * dp[b.length]) / (a.length + b.length)) * 100) / 100;
}

/** Joins the pieces of one interaction's passage (possibly spread over paragraphs). */
export function passageTextByInteraction(passages: Passage[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of passages) out[p.interactionId] = out[p.interactionId] ? `${out[p.interactionId]}\n${p.text}` : p.text;
  return out;
}

/** Called on every save: records a versioned snapshot and rebuilds editor_history. */
export function extractHistory(doc: DocumentRecord): EditorHistory {
  const { paragraphs, passages } = readEditorState(doc.editorState);
  const current = passageTextByInteraction(passages);
  const last = doc.snapshots[doc.snapshots.length - 1];
  const words = paragraphs.join(' ').split(/\s+/).filter(Boolean).length;
  const changed = !last || last.words !== words || JSON.stringify(last.passages) !== JSON.stringify(current);
  if (changed) {
    const snap: Snapshot = { version: (last?.version ?? 0) + 1, at: new Date().toISOString(), words, passages: current };
    doc.snapshots.push(snap);
  }
  const version = doc.snapshots[doc.snapshots.length - 1]?.version ?? 0;

  const nodes: HistoryNode[] = [];
  const edges: HistoryEdge[] = [];
  for (const it of doc.interactions) {
    const pid = `prompt:${it.id}`;
    nodes.push({ id: pid, kind: 'prompt', interactionId: it.id, text: it.prompt, at: it.createdAt });
    let prevOut: string | null = null;
    for (const o of it.outputs) {
      const oid = `output:${o.id}`;
      nodes.push({ id: oid, kind: 'ai_output', interactionId: it.id, text: o.text, status: o.status, at: o.createdAt });
      edges.push({ from: pid, to: oid, kind: 'prompted' });
      if (prevOut) edges.push({ from: prevOut, to: oid, kind: 'regenerated' });
      prevOut = oid;
    }
    const inserted = it.outputs.find((o) => o.status === 'inserted');
    if (!inserted) continue;
    // passage versions over the snapshot history
    const versions: { text: string; at: string }[] = [];
    for (const s of doc.snapshots) {
      const t = s.passages[it.id];
      if (t !== undefined && versions[versions.length - 1]?.text !== t) versions.push({ text: t, at: s.at });
    }
    let prev = `output:${inserted.id}`;
    versions.forEach((v, i) => {
      const vid = `passage_version:${it.id}:${i}`;
      nodes.push({ id: vid, kind: 'passage_version', interactionId: it.id, text: v.text, at: v.at });
      edges.push({ from: prev, to: vid, kind: i === 0 ? 'inserted_as' : 'revised_to' });
      prev = vid;
    });
    const present = current[it.id] !== undefined;
    nodes.push({
      id: `passage:${it.id}`,
      kind: 'passage',
      interactionId: it.id,
      text: current[it.id] ?? versions[versions.length - 1]?.text ?? inserted.text,
      status: present ? 'present' : 'removed',
      changed: present ? changedShare(inserted.text, current[it.id]) : 1,
    });
    edges.push({ from: prev, to: `passage:${it.id}`, kind: versions.length ? 'revised_to' : 'inserted_as' });
  }
  const chars = paragraphs.join('\n').length;
  const aiChars = passages.reduce((n, p) => n + (p.end - p.start), 0);
  return {
    version,
    nodes,
    edges,
    passages,
    paragraphs,
    stats: {
      chars,
      aiChars,
      interactions: doc.interactions.length,
      generations: doc.interactions.reduce((n, i) => n + i.outputs.length, 0),
    },
  };
}
