// One prompt per model operation. Each is built only from the representations in the preceding state.

export const SYSTEM_TEXT =
  'You are a careful writing assistant inside a document editor. You output only the requested text, in Markdown where structure helps, never commentary, never code fences.';

export const SYSTEM_SVG =
  'You are an SVG illustrator inside a drawing editor. You output only one self-contained SVG document (no scripts, no external images or fonts, no foreignObject), never commentary or code fences. Use a viewBox and give meaningful ids to the main elements.';

/** Process 1 [model generate]~ : r1 -> r2_1 */
export const generateTextPrompt = (r1) =>
  `Write the text described below. Use Markdown headings and paragraphs where they help.\n\n<request>${r1}</request>\n\nReply with the text only.`;

/** Process 4 [model modify]~ : r2_3 + r10 -> r2_4 */
export const globalEditPrompt = (r2, r10) =>
  `Revise the whole document according to the instruction.\n\n<document>\n${r2}\n</document>\n\n<instruction>${r10}</instruction>\n\nReply with the complete revised document only.`;

/** Process 6 [model generate]~ : r11 -> r12_1 */
export const generateSvgPrompt = (r11) =>
  `Create an SVG drawing of the following.\n\n<request>${r11}</request>\n\nUse viewBox="0 0 800 600". Reply with the SVG code only, starting with <svg and ending with </svg>.`;
