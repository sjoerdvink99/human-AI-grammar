// End-to-end walkthrough of all nine processes against a running server (makes real model calls).
// Usage: node scripts/walkthrough.mjs [baseUrl]   — use a throwaway DATA_DIR for the server.
const B = process.argv[2] || 'http://localhost:5173';
const api = async (path, method = 'GET', body) => {
  const r = await fetch(B + path, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  const d = await r.json();
  if (!r.ok) throw new Error(`${method} ${path}: ${d.error}`);
  return d;
};
const log = (...a) => console.log('✓', ...a);

let s = await api('/api/state');
log('state', s.robot_images.length, 'robots');

// Process 1: two rounds of the slider loop for three robots (third robot reuses cached speech)
const robots = s.robot_images.slice(0, 3);
for (const r of robots) {
  const c = await api('/api/voice-configs', 'POST', { robot_id: r.id });
  for (let k = 0; k < (r === robots[0] ? 2 : 1); k++) {
    const t = Date.now();
    const round = await api(`/api/voice-configs/${c.id}/round`, 'POST');
    log(`P1 ${r.id} round ${round.round} (${round.dimension}) ${round.candidates.length} voices in ${((Date.now() - t) / 1000).toFixed(1)}s, timbres:`, [...new Set(round.candidates.map((x) => x.plan.voice))].join(','));
    const pick = round.candidates[(k * 2 + robots.indexOf(r) * 3) % round.candidates.length];
    const { config } = await api(`/api/voice-configs/${c.id}/choose`, 'POST', { value: pick.value, participant: 'p1' });
    log(`P1 composed -> round ${config.round}`, JSON.stringify(config.params));
  }
}
const audio = await fetch(`${B}/audio/${(await api('/api/state')).voices[0].audio}`);
log('voice audio served', audio.status, audio.headers.get('content-type'));

// Processes 2 & 3: tagging by two participants
s = await api('/api/state');
for (const [kind, items] of [['image', s.robot_images.map((r) => r.id)], ['voice', s.voices.map((v) => v.id)]]) {
  for (const it of items.slice(0, 3)) await api(`/api/tags/${kind}/${it}`, 'POST', { participant: 'p1', new_tags: ['friendly', kind === 'image' ? 'boxy' : 'deep'] });
  const existing = await api(`/api/tags/${kind}/${items[0]}`);
  const merged = await api(`/api/tags/${kind}/${items[0]}`, 'POST', { participant: 'p2', new_tags: ['cute', 'friendly'], feedback: existing.map((t) => ({ tag_id: t.id, rating: 4 })) });
  log(`P${kind === 'image' ? 2 : 3} tags on ${items[0]}:`, merged.map((t) => `${t.text}(${1 + t.endorsed_by.length})`).join(' '));
}

// Process 4: attributes
const src = await api('/api/attribute-sources');
const attrs = await api('/api/attributes', 'PUT', { attributes: [src.image[0].text, src.voice[1].text, 'humanlike', 'machinelike', 'warm', 'competent'] });
log('P4 attributes', attrs.join(', '));

// Processes 5 & 6: three simulated raters
const rnd = (() => { let x = 1; return () => ((x = (x * 16807) % 2147483647) / 2147483647); })();
for (const p of ['p1', 'p2', 'p3']) {
  for (const [kind, items] of [['image', s.robot_images], ['voice', s.voices]]) {
    for (const [i, it] of items.entries()) {
      const latent = [Math.sin(i), Math.cos(i * 1.7)];
      const rows = attrs.map((a, j) => ({ item_id: it.id, attribute: a, value: Math.max(1, Math.min(7, Math.round(4 + 2 * latent[j % 2] * (j % 3 ? 1 : -1) + rnd() * 1.2 - 0.6))) }));
      await api(`/api/ratings/${kind}`, 'POST', { participant: p, rows });
    }
  }
}
const it = await api('/api/ratings/image'), vt = await api('/api/ratings/voice');
log('P5 image_ratings rows', it.rows.length, 'first means', JSON.stringify(it.rows[0].means));
log('P6 voice_ratings rows', vt.rows.length);

// Process 7
const f = await api('/api/factors');
log('P7 factors', f.factors.map((x) => `${x.id}=${x.name}`).join('; '), 'eig', f.eigenvalues.map((v) => v.toFixed(2)).join(','));

// Process 8 (features normally computed in the browser; synthetic here)
for (const r of s.robot_images) await api(`/api/robot-images/${r.id}/features`, 'POST', { features: Array.from({ length: 16 }, (_, k) => Math.sin(k * (r.id.length + Number(r.id.split('_')[1] || 1)))) });
const mv = await api('/api/match/visual', 'POST', { robot_id: s.robot_images[5].id });
log('P8 visual matches', mv.map((m) => `${m.robot.name}:${m.similarity.toFixed(2)}`).join(' '));

// Process 9
const mp = await api('/api/match/profile', 'POST', { target: f.factors.map(() => 0.5) });
log('P9 profile matches', mp.matches.map((m) => `${m.robot.name}:${m.similarity.toFixed(2)}`).join(' '));
