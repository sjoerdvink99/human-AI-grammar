// Shared, deterministic session logic (used by the browser and by tests).
// Implements tool_1 select in processes 7 and 8: picking the current component of the reading session.

/** Flatten book pages + learning contents into the ordered reading sequence. */
export function buildSequence(book, learningContents) {
  const items = [];
  for (const p of book.pages) {
    items.push({ id: `page-${p.page}`, page: p.page, kind: 'page', type: 'page', text: p.text });
    for (const lc of learningContents.filter((l) => l.page === p.page)) {
      for (const c of lc.components) {
        items.push({ id: c.id, page: p.page, kind: 'component', type: c.type, concept: lc.concept, text: c.text });
      }
    }
  }
  return items;
}

/**
 * tool_1 select: given the sequence, the delegation and the child's navigation, return the next index
 * and the current item, tagged with who presents it (robot → process 7, parent → process 8).
 */
export function selectItem(sequence, delegation, index, navigation) {
  let next = index;
  if (navigation === 'next') next = index + 1;
  else if (navigation === 'back') next = index - 1;
  // 'repeat' or undefined keeps the index
  next = Math.max(0, Math.min(sequence.length, next));
  if (next >= sequence.length) return { index: next, item: null, done: true };
  const item = sequence[next];
  return { index: next, item: { ...item, actor: delegation.assignments[item.id] || 'robot' }, done: false };
}
