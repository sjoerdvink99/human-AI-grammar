const bad = (m) => Object.assign(new Error(m), { status: 400 });
// Validation applied to generative outputs and human inputs.

export function text(value, name, { min = 1, max = 20000 } = {}) {
  const s = typeof value === 'string' ? value.trim() : '';
  if (s.length < min) throw bad(`${name} is empty or too short`);
  if (s.length > max) throw bad(`${name} is too long`);
  return s;
}

export function list(value, name, { min = 1, max = 50 } = {}) {
  if (!Array.isArray(value)) throw bad(`${name} must be a list`);
  if (value.length < min) throw bad(`${name} needs at least ${min} item(s)`);
  if (value.length > max) throw bad(`${name} allows at most ${max} item(s)`);
  return value;
}

/** Selection must refer into the collection it selects from. */
export function selection(ids, collection, name) {
  list(ids, name, { min: 0 });
  const known = new Set(collection.map((c) => c.id));
  const unknown = ids.filter((id) => !known.has(id));
  if (unknown.length) throw bad(`${name} refers to unknown item(s): ${unknown.join(', ')}`);
  return [...new Set(ids)];
}

/** Make a model-written SVG safe and well-formed enough to serve as an image file. */
export function sanitizeSvg(raw) {
  let svg = String(raw || '').trim();
  svg = svg.replace(/^```(?:svg|xml)?\s*/i, '').replace(/```\s*$/, '').trim();
  const start = svg.indexOf('<svg');
  const end = svg.lastIndexOf('</svg>');
  if (start < 0 || end < start) throw bad('Image model did not return an SVG');
  svg = svg.slice(start, end + 6);
  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/(href\s*=\s*)("|')(?!#)[^"']*\2/gi, '$1"#"');
  if (!/xmlns=/.test(svg.slice(0, 300))) svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  return svg;
}
