// Validation of human inputs (community_design, responder) and of generative outputs.

const str = (v, max = 4000) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const clampInt = (v, lo, hi, dflt) => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
};
const handle = (s) => str(s, 40).toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '') || 'member';

export function validateDesign(d) {
  if (!d || typeof d !== 'object') throw new Error('community_design must be an object');
  const lines = (v) => (Array.isArray(v) ? v : String(v || '').split('\n')).map((x) => str(x, 500)).filter(Boolean);
  const out = {
    name: str(d.name, 120) || 'Untitled community',
    goal: str(d.goal, 1500),
    rules: lines(d.rules).slice(0, 20),
    seedPersonas: lines(d.seedPersonas).slice(0, 20),
    numPersonas: clampInt(d.numPersonas, 2, 40, 10),
    numPosts: clampInt(d.numPosts, 1, 12, 4),
    repliesPerPost: clampInt(d.repliesPerPost, 1, 10, 4),
  };
  if (!out.goal) throw new Error('community goal is required');
  return out;
}

export function validateResponder(r) {
  const types = ['troll', 'member', 'moderator', 'custom'];
  if (!r || !types.includes(r.type)) throw new Error(`responder.type must be one of ${types.join(', ')}`);
  return { type: r.type, username: r.username ? handle(r.username) : '', description: str(r.description, 800) };
}

// personas* (language*): list of {username, description}; usernames made unique.
export function validatePersonas(v, min = 1) {
  if (!Array.isArray(v)) throw new Error('expected an array of personas');
  const seen = new Set();
  const out = [];
  for (const p of v) {
    const description = str(p?.description, 600);
    if (!description) continue;
    let u = handle(p.username);
    while (seen.has(u)) u += '_';
    seen.add(u);
    out.push({ id: `persona_${out.length + 1}`, username: u, description });
  }
  if (out.length < min) throw new Error(`expected at least ${min} personas`);
  return out;
}

export function validatePost(v) {
  const title = str(v?.title, 200), body = str(v?.body, 3000);
  if (!title && !body) throw new Error('empty post');
  return { title: title || body.slice(0, 60), body };
}

// replies* (language*): list of {author, text, replyTo}; authors restricted to the allowed set when given.
export function validateReplies(v, { allowed = null, firstAuthor = null } = {}) {
  if (!Array.isArray(v)) throw new Error('expected an array of replies');
  const out = v.map((r) => ({ author: handle(r?.author), text: str(r?.text, 2000), replyTo: Number.isInteger(r?.replyTo) ? r.replyTo : 0 }))
    .filter((r) => r.text);
  if (!out.length) throw new Error('no replies');
  if (allowed && allowed.length) {
    for (const r of out) if (!allowed.includes(r.author)) r.author = allowed[out.indexOf(r) % allowed.length];
  }
  if (firstAuthor) out[0].author = firstAuthor;
  return out;
}
