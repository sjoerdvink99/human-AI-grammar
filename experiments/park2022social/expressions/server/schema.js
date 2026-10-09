// Typed representations and their validation.

const clampInt = (v, lo, hi, dflt) => {
  const n = Number.parseInt(v, 10);
  if (Number.isNaN(n)) return dflt;
  return Math.min(hi, Math.max(lo, n));
};
const str = (v, max = 4000) => String(v ?? '').trim().slice(0, max);
const strList = (v) => (Array.isArray(v) ? v : String(v ?? '').split('\n'))
  .map((s) => str(s, 1000)).filter(Boolean);

/** community_design: instruction record */
export function validateCommunityDesign(input = {}) {
  const design = {
    name: str(input.name, 80),
    goal: str(input.goal, 2000),
    rules: strList(input.rules),
    seedMembers: strList(input.seedMembers),
    personaCount: clampInt(input.personaCount, 3, 30, 10),
    postCount: clampInt(input.postCount, 1, 12, 5),
    repliesPerPost: clampInt(input.repliesPerPost, 1, 10, 4),
  };
  if (!design.name) throw new Error('Community name is required');
  if (!design.goal) throw new Error('Community goal is required');
  return design;
}

/** responder_1: instruction record (process 2) */
export function validateResponder(input = {}) {
  const r = {
    username: str(input.username, 40).replace(/\s+/g, '_'),
    description: str(input.description, 1000),
    followUps: clampInt(input.followUps, 0, 8, 3),
  };
  if (!r.username) throw new Error('Responder username is required');
  if (!r.description) throw new Error('Responder description is required');
  return r;
}

/** multiverse_scenario_1: instruction record (process 5) */
export function validateMultiverseScenario(input = {}) {
  return {
    alternatives: clampInt(input.alternatives, 2, 5, 3),
    repliesPerAlternative: clampInt(input.repliesPerAlternative, 1, 8, 3),
    direction: str(input.direction, 1000),
  };
}

// ---- JSON schemas for structured model output ----

export const personasSchema = {
  type: 'object',
  properties: {
    personas: {
      type: 'array',
      items: {
        type: 'object',
        properties: { username: { type: 'string' }, description: { type: 'string' } },
        required: ['username', 'description'],
      },
    },
  },
  required: ['personas'],
};

export const postSchema = {
  type: 'object',
  properties: { title: { type: 'string' }, body: { type: 'string' } },
  required: ['title', 'body'],
};

const replyItem = {
  type: 'object',
  properties: {
    author: { type: 'string' },
    replyTo: { type: 'string', description: 'id of the post or reply this responds to' },
    text: { type: 'string' },
  },
  required: ['author', 'replyTo', 'text'],
};

export const repliesSchema = {
  type: 'object',
  properties: { replies: { type: 'array', items: replyItem } },
  required: ['replies'],
};

export const alternativesSchema = {
  type: 'object',
  properties: {
    alternatives: {
      type: 'array',
      items: {
        type: 'object',
        properties: { replies: { type: 'array', items: replyItem } },
        required: ['replies'],
      },
    },
  },
  required: ['alternatives'],
};
