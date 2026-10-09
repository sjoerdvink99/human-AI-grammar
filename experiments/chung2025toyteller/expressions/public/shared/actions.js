// The action space shared by action_embedding (from motion, model_1) and
// sentence_embedding (from text, model_5). Each dimension is in 0..1.
export const AXES = [
  ['energy', 'how vigorous / effortful the movement is'],
  ['contact', 'how much the characters touch each other'],
  ['aggression', 'hostile, forceful intent'],
  ['affection', 'warm, friendly, caring intent'],
  ['locomotion', 'how much the body travels across the stage'],
  ['vertical', 'jumping, rising, reaching up (high) vs crouching (0)'],
  ['upper_body', 'how much the action is carried by arms and torso rather than legs'],
  ['tempo', 'speed of the movement'],
];
export const AXIS_NAMES = AXES.map(([n]) => n);

// Library of reference actions for tool match (process 6) and the soft prompt (processes 4, 10).
//                                     energy contact aggr  affec  locom  vert   upper  tempo
export const ACTION_LIBRARY = [
  ['wave', 'waves a hand in greeting',                    [0.2, 0.0, 0.0, 0.7, 0.0, 0.6, 0.9, 0.5]],
  ['bow', 'bows politely',                                [0.2, 0.0, 0.0, 0.6, 0.0, 0.1, 0.7, 0.2]],
  ['handshake', 'shakes hands',                           [0.3, 0.8, 0.0, 0.6, 0.2, 0.4, 0.9, 0.4]],
  ['hug', 'hugs the other',                               [0.4, 1.0, 0.0, 1.0, 0.3, 0.4, 0.9, 0.3]],
  ['high_five', 'gives a high five',                      [0.5, 0.7, 0.0, 0.8, 0.2, 0.9, 0.9, 0.7]],
  ['push', 'pushes the other away',                       [0.7, 0.9, 0.8, 0.0, 0.3, 0.4, 0.9, 0.6]],
  ['punch', 'throws a punch',                             [0.9, 0.8, 1.0, 0.0, 0.2, 0.5, 0.9, 0.9]],
  ['kick', 'kicks',                                       [0.9, 0.7, 0.9, 0.0, 0.1, 0.3, 0.1, 0.9]],
  ['point', 'points at something or someone',             [0.2, 0.0, 0.2, 0.2, 0.0, 0.5, 0.9, 0.4]],
  ['beckon', 'gestures the other to come closer',          [0.2, 0.0, 0.0, 0.6, 0.0, 0.4, 0.9, 0.4]],
  ['walk_toward', 'walks toward the other',               [0.3, 0.0, 0.2, 0.4, 0.8, 0.2, 0.2, 0.4]],
  ['run_away', 'runs away',                               [0.8, 0.0, 0.0, 0.0, 1.0, 0.2, 0.2, 0.9]],
  ['chase', 'chases the other',                           [0.9, 0.2, 0.6, 0.1, 1.0, 0.2, 0.2, 0.9]],
  ['jump_joy', 'jumps for joy',                           [0.8, 0.0, 0.0, 0.7, 0.1, 1.0, 0.6, 0.8]],
  ['dance', 'dances',                                     [0.7, 0.2, 0.0, 0.7, 0.4, 0.6, 0.6, 0.7]],
  ['cower', 'cowers / crouches in fear',                  [0.3, 0.0, 0.0, 0.0, 0.1, 0.0, 0.6, 0.5]],
  ['fall', 'falls down',                                  [0.6, 0.0, 0.1, 0.0, 0.2, 0.0, 0.5, 0.7]],
  ['shrug', 'shrugs',                                     [0.1, 0.0, 0.0, 0.2, 0.0, 0.5, 0.9, 0.3]],
  ['give_object', 'hands something over',                  [0.3, 0.5, 0.0, 0.7, 0.2, 0.4, 0.9, 0.3]],
  ['threaten', 'raises fists threateningly',              [0.6, 0.0, 0.9, 0.0, 0.2, 0.6, 0.9, 0.5]],
].map(([name, gloss, vector]) => ({ name, gloss, vector }));

export function cosine(a, b) {
  let d = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { d += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na && nb ? d / Math.sqrt(na * nb) : 0;
}

/** Validate an embedding returned by a model: object keyed by axis or an array of 8 numbers. */
export function validateEmbedding(e) {
  const arr = Array.isArray(e) ? e : AXIS_NAMES.map((n) => e?.[n]);
  if (arr.length !== AXIS_NAMES.length) throw new Error(`embedding must have ${AXIS_NAMES.length} values`);
  return arr.map((v) => {
    const n = Number(v);
    if (!Number.isFinite(n)) throw new Error('embedding values must be numbers');
    return Math.round(Math.min(1, Math.max(0, n)) * 100) / 100;
  });
}

export const embeddingToObject = (v) => Object.fromEntries(AXIS_NAMES.map((n, i) => [n, v[i]]));
