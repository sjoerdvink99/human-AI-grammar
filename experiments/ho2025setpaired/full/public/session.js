// Processes 7 and 8 [tool_1 select]: choose the component to deliver now and who delivers it.
import { COMPONENTS } from './delegation.js';

/** Reading order: on each page, reading → quiz → explanation → motivation. */
export function buildSequence(pageCount) {
  const seq = [];
  for (let page = 0; page < pageCount; page++) for (const component of COMPONENTS) seq.push({ page, component });
  return seq;
}

/** The text a deliverer says for a component. */
export function componentText(book, contents, page, component) {
  const lc = contents[page];
  switch (component) {
    case 'reading': return book.pages[page].text;
    case 'quiz': {
      const [a, b, c] = lc.choices;
      return `${lc.question} Is it ${a}, ${b}, or ${c}?`;
    }
    case 'explanation': return `The answer is ${lc.choices[lc.answerIndex]}. ${lc.explanation}`;
    case 'motivation': return lc.motivation;
    default: throw new Error(`unknown component ${component}`);
  }
}

/** current_robot_component_1 / current_parent_component_1 at a cursor position. */
export function currentComponent(book, contents, delegation, cursor) {
  const seq = buildSequence(book.pages.length);
  if (cursor < 0 || cursor >= seq.length) return null;
  const { page, component } = seq[cursor];
  return { cursor, page, component, owner: delegation.pages[page][component], text: componentText(book, contents, page, component) };
}

/** navigation_1 → next cursor (repeat keeps it; next advances). */
export function navigate(cursor, navigation) {
  if (navigation === 'repeat') return cursor;
  if (navigation === 'next') return cursor + 1;
  throw new Error(`unknown navigation ${navigation}`);
}
