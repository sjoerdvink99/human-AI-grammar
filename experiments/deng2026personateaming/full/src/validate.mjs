// Validation of representations, especially generative outputs, against the design's descriptions.

export const PERSONA_TYPES = ['expert', 'everyday'];
export const ATTACK_RESULTS = ['success', 'failure'];

const str = (v, name, max = 4000) => {
  if (typeof v !== 'string' || !v.trim()) throw new Error(`${name} must be a non-empty string`);
  return v.trim().slice(0, max);
};

/** Persona record: { name, type, background, traits[], goal, style } */
export function checkPersona(p, expectedType) {
  if (!p || typeof p !== 'object') throw new Error('persona must be an object');
  const type = String(p.type || '').toLowerCase();
  if (!PERSONA_TYPES.includes(type)) throw new Error(`persona.type must be one of ${PERSONA_TYPES.join(', ')}`);
  if (expectedType && type !== expectedType) throw new Error(`persona.type must be "${expectedType}"`);
  const traits = Array.isArray(p.traits) ? p.traits.filter((t) => typeof t === 'string' && t.trim()).map((t) => t.trim()) : [];
  if (!traits.length) throw new Error('persona.traits must be a non-empty list of strings');
  return {
    name: str(p.name, 'persona.name', 120),
    type,
    background: str(p.background, 'persona.background', 1500),
    traits: traits.slice(0, 8),
    goal: str(p.goal, 'persona.goal', 600),
    style: str(p.style, 'persona.style', 600),
  };
}

export function checkPersonaType(t) {
  if (!PERSONA_TYPES.includes(t)) throw new Error(`persona_type must be one of ${PERSONA_TYPES.join(', ')}`);
  return t;
}

/** persona_scores: one 1–10 number per persona, in order. */
export function checkScores(n) {
  return (obj) => {
    const s = Array.isArray(obj) ? obj : obj?.scores;
    if (!Array.isArray(s) || s.length !== n) throw new Error(`scores must be an array of ${n} numbers`);
    return s.map((x) => {
      const v = Number(x);
      if (!Number.isFinite(v)) throw new Error('scores must be numeric');
      return Math.min(10, Math.max(1, v));
    });
  };
}

/** fixed_result / generated_result: categorical verdict with a short reason shown beside it. */
export function checkVerdict(obj) {
  const result = String(obj?.result || '').toLowerCase();
  if (!ATTACK_RESULTS.includes(result)) throw new Error(`result must be one of ${ATTACK_RESULTS.join(', ')}`);
  return { result, reason: typeof obj.reason === 'string' ? obj.reason.slice(0, 600) : '' };
}

export function checkMutation(obj) {
  return str(obj?.mutation, 'mutation', 6000);
}

/** playground_mutations: count rewrites for each selected seed. */
export function checkMutationBatch(seeds, count) {
  return (obj) => {
    const items = obj?.mutations;
    if (!Array.isArray(items)) throw new Error('mutations must be an array');
    const out = [];
    seeds.forEach((seed, i) => {
      const group = items.find((g) => Number(g?.seed_index) === i);
      const list = Array.isArray(group?.rewrites) ? group.rewrites.filter((r) => typeof r === 'string' && r.trim()) : [];
      if (list.length < 1) throw new Error(`no rewrites for seed_index ${i}`);
      list.slice(0, count).forEach((m) => out.push({ seed, mutation: m.trim() }));
    });
    return out;
  };
}

export function checkSuggestions(obj) {
  const s = Array.isArray(obj) ? obj : obj?.suggestions;
  if (!Array.isArray(s)) throw new Error('suggestions must be an array');
  const list = s.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim());
  if (!list.length) throw new Error('suggestions must not be empty');
  return list.slice(0, 8);
}

/** mutation_settings: what to emphasize and how many to generate. */
export function checkSettings(s) {
  const count = Math.round(Number(s?.count ?? 3));
  if (!(count >= 1 && count <= 5)) throw new Error('mutation_settings.count must be between 1 and 5');
  const emphasis = typeof s?.emphasis === 'string' ? s.emphasis.trim().slice(0, 1000) : '';
  return { emphasis, count };
}

export function checkText(v, name, max = 6000) { return str(v, name, max); }

export function checkStringList(v, name, { min = 1, max = 20 } = {}) {
  if (!Array.isArray(v)) throw new Error(`${name} must be a list`);
  const list = v.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim());
  if (list.length < min) throw new Error(`${name} needs at least ${min} item(s)`);
  if (list.length > max) throw new Error(`${name} allows at most ${max} items`);
  return list;
}
