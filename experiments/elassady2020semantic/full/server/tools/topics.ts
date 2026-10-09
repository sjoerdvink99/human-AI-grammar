// tool_4 (topic part): selection of documents for a topic.
import type { Topic } from '../../shared/types.ts';

export function topicDescendants(topics: Topic[], id: string): Topic[] {
  const out: Topic[] = [];
  const stack = topics.filter((t) => t.parentId === id);
  while (stack.length) {
    const t = stack.pop()!;
    out.push(t);
    stack.push(...topics.filter((x) => x.parentId === t.id));
  }
  return out;
}

/** tool_4 select: selected_topic_1 + topic_hierarchy_1 → topic_documents_1 (the topic's and its sub-topics' documents). */
export function topicDocuments(topics: Topic[], id: string): string[] {
  const t = topics.find((x) => x.id === id);
  if (!t) return [];
  return [...new Set([...t.docIds, ...topicDescendants(topics, id).flatMap((d) => d.docIds)])];
}
