// tool_2 presets: data transformation helpers offered as JavaScript node templates.
// Code is a function body; it receives `inputs` (by handle name) and `helpers` ({ splitList, asText }).

export const JS_PRESETS = {
  split_list: {
    title: 'Split list',
    op: 'decompose',
    inputs: ['text'],
    code: '// Split a numbered / bulleted / comma list into items\nreturn helpers.splitList(inputs.text);',
  },
  join: {
    title: 'Join items',
    op: 'compose',
    inputs: ['items'],
    code: "const items = Array.isArray(inputs.items) ? inputs.items : [inputs.items];\nreturn items.map(helpers.asText).join('\\n\\n');",
  },
  append_text: {
    title: 'Append text',
    op: 'modify',
    inputs: ['text'],
    code: "return helpers.asText(inputs.text) + '\\n\\nThe End.';",
  },
  filter_by_labels: {
    title: 'Filter by labels',
    op: 'select',
    inputs: ['items', 'labels'],
    code: "// Keep items whose label is in KEEP\nconst KEEP = ['summer'];\nreturn inputs.items.filter((_, i) => KEEP.includes(String(inputs.labels[i])));",
  },
  format_query: {
    title: 'Format search query',
    op: 'translate',
    inputs: ['names'],
    code: "const names = Array.isArray(inputs.names) ? inputs.names : [inputs.names];\nreturn { q: names.join(' '), terms: names, maxResults: 5 };",
  },
  format_reply: {
    title: 'Format search reply',
    op: 'compose',
    inputs: ['matches'],
    code: "if (!inputs.matches.length) return \"Sorry, I couldn't find that music.\";\nreturn 'Here is what I found:\\n' + inputs.matches.map((m, i) => `${i + 1}. ${m.title}${m.artist ? ' — ' + m.artist : ''} ${m.url}`).join('\\n');",
  },
  custom: {
    title: 'Custom function',
    op: 'custom',
    inputs: ['input'],
    code: 'return inputs.input;',
  },
};
