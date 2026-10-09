// story_script: artifact record — the story the storyline visualizes.
// { title, timeframes, characters: [{id, name, color}], sessions: [{id, start, end, members, location}] }
// A session is a group of characters meeting during timeframes [start, end).

export const PALETTE = ['#2a6fdb', '#e4572e', '#17a398', '#f2a541', '#8e5bd6', '#d1495b', '#4c956c', '#5c677d', '#c17c74', '#00a6a6'];

export const SAMPLE_SCRIPT = {
  title: 'The Lighthouse at Gull Point',
  timeframes: 10,
  characters: [
    { id: 'mara', name: 'Mara', color: PALETTE[0] },
    { id: 'theo', name: 'Theo', color: PALETTE[1] },
    { id: 'ines', name: 'Ines', color: PALETTE[2] },
    { id: 'rook', name: 'Rook', color: PALETTE[3] },
    { id: 'pell', name: 'Pell', color: PALETTE[4] },
    { id: 'juno', name: 'Juno', color: PALETTE[5] },
  ],
  sessions: [
    { id: 's1', start: 0, end: 2, members: ['mara', 'theo'], location: 'Lighthouse' },
    { id: 's2', start: 0, end: 3, members: ['ines', 'rook'], location: 'Harbour' },
    { id: 's3', start: 0, end: 2, members: ['pell'], location: 'Market' },
    { id: 's4', start: 2, end: 4, members: ['mara', 'pell'], location: 'Market' },
    { id: 's5', start: 2, end: 3, members: ['theo'], location: 'Lighthouse' },
    { id: 's6', start: 3, end: 5, members: ['theo', 'rook', 'juno'], location: 'Cliffs' },
    { id: 's7', start: 3, end: 5, members: ['ines'], location: 'Harbour' },
    { id: 's8', start: 4, end: 6, members: ['mara'], location: 'Lighthouse' },
    { id: 's9', start: 4, end: 7, members: ['pell'], location: 'Market' },
    { id: 's10', start: 5, end: 7, members: ['theo', 'ines'], location: 'Harbour' },
    { id: 's11', start: 5, end: 8, members: ['rook', 'juno'], location: 'Cliffs' },
    { id: 's12', start: 6, end: 8, members: ['mara'], location: 'Lighthouse' },
    { id: 's13', start: 7, end: 10, members: ['theo', 'pell', 'ines'], location: 'Market' },
    { id: 's14', start: 8, end: 10, members: ['mara', 'rook', 'juno'], location: 'Lighthouse' },
  ],
};

/** Validate a story script; returns a list of error strings (empty when valid). */
export function validateScript(s) {
  const errors = [];
  if (!s || typeof s !== 'object') return ['Script must be a JSON object.'];
  if (!Number.isInteger(s.timeframes) || s.timeframes < 1 || s.timeframes > 60) errors.push('timeframes must be an integer between 1 and 60.');
  if (!Array.isArray(s.characters) || s.characters.length === 0) errors.push('characters must be a non-empty array.');
  if (!Array.isArray(s.sessions)) errors.push('sessions must be an array.');
  if (errors.length) return errors;
  const ids = new Set();
  for (const c of s.characters) {
    if (!c || typeof c.id !== 'string' || !c.id) errors.push('every character needs a string id.');
    else if (ids.has(c.id)) errors.push(`duplicate character id "${c.id}".`);
    else ids.add(c.id);
  }
  const occupied = {}; // char -> t -> session id
  const sids = new Set();
  for (const ss of s.sessions) {
    if (!ss || typeof ss.id !== 'string') { errors.push('every session needs a string id.'); continue; }
    if (sids.has(ss.id)) errors.push(`duplicate session id "${ss.id}".`);
    sids.add(ss.id);
    if (!Number.isInteger(ss.start) || !Number.isInteger(ss.end) || ss.start < 0 || ss.end > s.timeframes || ss.start >= ss.end)
      errors.push(`session "${ss.id}" needs 0 <= start < end <= timeframes.`);
    if (!Array.isArray(ss.members) || ss.members.length === 0) { errors.push(`session "${ss.id}" needs members.`); continue; }
    for (const m of ss.members) {
      if (!ids.has(m)) { errors.push(`session "${ss.id}" references unknown character "${m}".`); continue; }
      for (let t = ss.start; t < ss.end; t++) {
        occupied[m] ??= {};
        if (occupied[m][t]) errors.push(`character "${m}" is in sessions "${occupied[m][t]}" and "${ss.id}" at time ${t}.`);
        occupied[m][t] = ss.id;
      }
    }
  }
  return errors;
}

/** Fill in missing names/colors. */
export function normalizeScript(s) {
  return {
    title: s.title || 'Untitled story',
    timeframes: s.timeframes,
    characters: s.characters.map((c, i) => ({ id: c.id, name: c.name || c.id, color: c.color || PALETTE[i % PALETTE.length] })),
    sessions: s.sessions.map((ss) => ({ id: ss.id, start: ss.start, end: ss.end, members: [...ss.members], location: ss.location || '' })),
  };
}
