// tool_3: comment selection and thread assembly (deterministic).
import { randomUUID } from 'node:crypto';
import type { CommentNode, GeneratedComment, Persona, ThreadPlan } from '../../shared/types.ts';

export const THREAD_COUNT = 3;

/** small seeded PRNG so selection is reproducible per simulation round */
export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = Math.imul(s ^ (s >>> 15), 2246822507) ^ Math.imul(s ^ (s >>> 13), 3266489909)), (s >>> 0) / 4294967296);
}

/**
 * tool_3 select: primary_comments* -> selected_primary_comments* + thread_personas*
 * Picks the comments most likely to spark discussion (longest, ties by order) and, for each,
 * 1–2 other selected personas to reply.
 */
export function selectThreads(primary: (GeneratedComment & { id: string })[], selected: Persona[], seed: number, threadCount = THREAD_COUNT): ThreadPlan[] {
  const rand = rng(seed);
  const chosen = [...primary].sort((a, b) => b.text.length - a.text.length || rand() - 0.5).slice(0, Math.min(threadCount, primary.length));
  return chosen.map((c) => {
    const others = selected.filter((p) => p.id !== c.personaId).sort(() => rand() - 0.5);
    return { commentId: c.id, personaIds: others.slice(0, 1 + Math.floor(rand() * 2)).map((p) => p.id) };
  });
}

function node(text: string, opts: Partial<CommentNode> & { author: string }): CommentNode {
  return { id: randomUUID(), isCreator: false, createdAt: new Date().toISOString(), replies: [], text, ...opts };
}

export function personaNode(text: string, p: Persona, extra: Partial<CommentNode> = {}): CommentNode {
  return node(text, { author: p.name, personaId: p.id, persona: p.description, ...extra });
}

/** tool_3 compose: primary_comments* + thread_comments* -> comments (tree) */
export function composeCommentTree(
  primary: (GeneratedComment & { id: string })[],
  threads: GeneratedComment[],
  personas: Persona[],
): CommentNode[] {
  const byId = new Map(personas.map((p) => [p.id, p]));
  return primary.map((c) => ({
    ...personaNode(c.text, byId.get(c.personaId)!),
    id: c.id,
    replies: threads.filter((t) => t.parentId === c.id && byId.has(t.personaId)).map((t) => personaNode(t.text, byId.get(t.personaId)!)),
  }));
}

/** Find a comment and the top-level thread it belongs to. */
export function findComment(tree: CommentNode[], id: string): { comment: CommentNode; root: CommentNode } | null {
  for (const root of tree) {
    if (root.id === id) return { comment: root, root };
    const r = root.replies.find((x) => x.id === id);
    if (r) return { comment: r, root };
  }
  return null;
}

/** tool_3 compose (process 2): add the creator's reply and the persona's response to the thread. */
export function appendExchange(tree: CommentNode[], selectedId: string, userReply: string, creatorName: string, generated: CommentNode): CommentNode[] {
  const found = findComment(tree, selectedId);
  if (!found) throw new Error('comment not found');
  const creator = node(userReply, { author: creatorName, isCreator: true });
  return tree.map((root) => (root.id === found.root.id ? { ...root, replies: [...root.replies, creator, generated] } : root));
}

/** tool_3 compose (process 3): add the persona comment at the top of the comment section. */
export function addTopLevelComment(tree: CommentNode[], c: CommentNode): CommentNode[] {
  return [c, ...tree];
}
