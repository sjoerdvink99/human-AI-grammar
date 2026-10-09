// End-to-end walk through the model processes against a running server (npm start).
// Usage: node scripts/smoke.mjs [baseUrl]
const BASE = process.argv[2] || 'http://localhost:5173';
const call = async (step, body) => {
  const t0 = Date.now();
  const r = await fetch(`${BASE}/api/step/${step}`, { method: 'POST', body: JSON.stringify(body) });
  const j = await r.json();
  console.log(`${r.ok ? 'ok ' : 'ERR'} ${step} ${Date.now() - t0}ms ${r.ok ? '' : j.error}`);
  if (!r.ok) process.exit(1);
  return j;
};
const setting = {
  title: 'The Lantern Market', location: 'a night market', era: 'fairy tale', mood: 'playful', premise: 'Two strangers meet.',
  characters: [{ id: 'A', name: 'Mira', description: 'acrobat', personality: 'bold', color: '#d9603b' }, { id: 'B', name: 'Tobin', description: 'old lantern seller', personality: 'cautious', color: '#3b7dd9' }],
};
const pose = (t, x, extra = {}) => ({ t, x, y: 0, facing: 1, torso: 0, head: 0, lShoulder: 5, lElbow: 10, rShoulder: -5, rElbow: 10, lHip: 3, lKnee: 3, rHip: -3, rKnee: 3, ...extra });
const userMotion = { duration: 2, keyframes: [pose(0, -1), pose(0.6, -0.8, { rShoulder: 160, rElbow: 20 }), pose(1.0, -0.8, { rShoulder: 140, rElbow: 60 }), pose(1.4, -0.8, { rShoulder: 160, rElbow: 20 }), pose(2, -0.8)] };

const which = process.argv[3] || 'all';
if (which === 'all' || which === '3') {
  // process 3 + 4
  const e = await call('extractActionEmbedding', { motion: userMotion }); console.log('  ', e.label, e.embedding.join(' '));
  const a = await call('assignActiveCharacter', { setting, motion: userMotion, embedding: e.embedding }); console.log('  ', a);
  const p = (await call('generateProactiveMotion', { setting, userMotion, embedding: e.embedding, active: a.active })).motion;
  const r = (await call('generateReactiveMotion', { setting, userMotion, proactive: p, active: a.active })).motion;
  const scene = (await call('composeScene', { active: a.active, proactive: p, reactive: r, userMotion, fidelity: 0.5 })).scene;
  console.log('   A x:', scene.tracks.A.keyframes.map((k) => k.x).join(','), ' B x:', scene.tracks.B.keyframes.map((k) => k.x).join(','));
  const e4 = await call('extractActionEmbedding', { motion: scene });
  const a4 = await call('assignActiveCharacter', { setting, motion: scene, embedding: e4.embedding });
  const sp = (await call('toSoftPrompt', { embedding: e4.embedding, active: a4.active })).softPrompt;
  const np = (await call('composeNarrationPrompt', { setting, scene, active: a4.active, softPrompt: sp })).narrationPrompt;
  console.log('   ', (await call('narrateScene', { narrationPrompt: np })).sentence);
}
if (which === 'all' || which === '5') {
  const sp = (await call('composeSentencePrompt', { setting, direction: 'Mira startles Tobin' })).sentencePrompt;
  const s = (await call('generateStorySentence', { sentencePrompt: sp })).sentence; console.log('   ', s);
  const se = (await call('embedSentence', { storySentence: s })).embedding;
  const nearest = (await call('matchActions', { embedding: se })).nearest; console.log('   ', nearest.map((n) => n.name).join(', '));
  const emb = (await call('composeEmbedding', { nearest })).embedding;
  const a = await call('assignCharacterFromSentence', { setting, storySentence: s, embedding: emb }); console.log('  ', a);
  const p = (await call('generateProactiveMotion', { setting, storySentence: s, embedding: emb, active: a.active })).motion;
  const r = (await call('generateReactiveMotion', { setting, storySentence: s, proactive: p, active: a.active })).motion;
  await call('composeScene', { active: a.active, proactive: p, reactive: r });
}
if (which === 'all' || which === '1') {
  const s2 = (await call('expandSetting', { setting })).setting; console.log('   ', s2.characters[1].personality);
  const pt = (await call('generatePortraits', { setting: s2 })).portraits; console.log('   ', pt.map((p) => p.svg.length));
}
