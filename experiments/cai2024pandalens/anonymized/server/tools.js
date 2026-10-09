// Deterministic tool steps (tool_1, tool_2, tool_3) from the design.

export function haversineM(a, b) {
  const R = 6371000, toR = (d) => (d * Math.PI) / 180;
  const dLat = toR(b.lat - a.lat), dLon = toR(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toR(a.lat)) * Math.cos(toR(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// tool_3 extract: r14 (location) -> r20 (place label)
export function tool3_extractPlaceLabel(location, savedPlaces = [], visitedLocations = []) {
  if (!location || !Number.isFinite(location.lat) || !Number.isFinite(location.lon)) return 'unknown';
  for (const p of savedPlaces) {
    if (haversineM(location, p) <= (p.radius || 150)) return p.name.toLowerCase();
  }
  const seen = visitedLocations.some((v) => v && haversineM(location, v) <= 300);
  return seen ? 'familiar place' : 'new place';
}

// tool_1 evaluate: (r17* + r18 + r19* + r20 + r5*) -> r21 (capture decision)
export function tool1_evaluateTriggers({ visualLabels = [], speechLabel = 'none', soundLabels = [], placeLabel = 'unknown' }, triggers = []) {
  const bySignal = {
    visual: visualLabels.map((s) => s.toLowerCase()),
    speech: [speechLabel],
    sound: soundLabels,
    place: [placeLabel],
  };
  const matches = (kw, observed) => observed.some((o) => o === kw || o.includes(kw) || (kw.includes(o) && o.length > 2) || o.replace(/s$/, '') === kw.replace(/s$/, ''));
  for (const t of triggers) {
    const observed = bySignal[t.signal] || [];
    const hit = t.keywords.find((kw) => matches(kw.toLowerCase(), observed));
    if (hit && !(t.signal === 'speech' && hit === 'none') && !(t.signal === 'place' && hit === 'unknown')) {
      return { decision: 'capture', triggerId: t.id, triggerLabel: t.label, matched: hit, signal: t.signal };
    }
  }
  return { decision: 'skip' };
}

const partOfDay = (h) => (h < 5 ? 'night' : h < 12 ? 'morning' : h < 17 ? 'afternoon' : h < 21 ? 'evening' : 'night');
const STOP = new Set('the a an and or but i me my we our you your it its is was were be been to of in on at for with that this there here so just really very about have has had do did not no yes oh um uh like'.split(' '));

// tool_2 extract: (r29 + r26 + r27) -> r30* (context tags) + r31 (context summary)
export function tool2_extractContext({ transcript = '', location, time, placeLabel, soundLevel }) {
  const d = new Date(time);
  const tags = [
    { type: 'weekday', value: d.toLocaleDateString('en-US', { weekday: 'long' }) },
    { type: 'partOfDay', value: partOfDay(d.getHours()) },
    { type: 'season', value: ['winter', 'winter', 'spring', 'spring', 'spring', 'summer', 'summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter'][d.getMonth()] },
  ];
  if (placeLabel && placeLabel !== 'unknown') tags.push({ type: 'place', value: placeLabel });
  if (location && Number.isFinite(location.lat)) tags.push({ type: 'coordinates', value: `${location.lat.toFixed(4)}, ${location.lon.toFixed(4)}` });
  if (Number.isFinite(soundLevel)) tags.push({ type: 'loudness', value: soundLevel < 0.01 ? 'quiet' : soundLevel < 0.08 ? 'moderate' : 'loud' });
  // capitalised words not at sentence start -> likely names
  const people = new Set();
  transcript.replace(/(?<![.!?]\s|^)\b([A-Z][a-z]{2,})\b/g, (_, w) => { if (!STOP.has(w.toLowerCase())) people.add(w); });
  for (const p of people) tags.push({ type: 'name', value: p });
  const freq = {};
  for (const w of transcript.toLowerCase().match(/[a-z']{4,}/g) || []) if (!STOP.has(w)) freq[w] = (freq[w] || 0) + 1;
  Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, 5).forEach(([w]) => tags.push({ type: 'keyword', value: w }));

  const summary = `${tags[0].value} ${tags[1].value}, ${d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}`
    + (placeLabel && placeLabel !== 'unknown' ? ` at ${/ place$/.test(placeLabel) ? 'a ' : ''}${placeLabel}` : '')
    + (people.size ? `, mentioning ${[...people].join(', ')}` : '');
  return { contextTags: tags, contextSummary: summary };
}

// tool_1 compose: -> r34 (moment record)
export function tool1_composeMoment({ time, location, trigger, voiceTranscript, contextTags, contextSummary, photoCaption, soundLabel, loudness }) {
  return {
    time, location: location || null, trigger: trigger || { decision: 'manual' },
    voiceTranscript, contextTags, contextSummary, photoCaption, soundLabel, loudness: loudness ?? null,
  };
}

// tool_1 expand: r28_1* + new memory -> r28_2*
export function tool1_expandMemories(memories, { id, moment, photo, voiceNote, ambientAudio, entry, followUp }) {
  const memory = {
    id, createdAt: new Date().toISOString(), moment, photo, voiceNote, ambientAudio,
    entry, followUp, versions: [{ entry, followUp, at: new Date().toISOString(), reason: 'generated' }], conversation: [],
  };
  return { memories: [...memories, memory], memory };
}

// tool_1 modify: (r35_2 + r36_2) saved back into the memory; earlier versions kept
export function tool1_modifyMemory(memory, { entry, followUp, question, replyText, replyAudio }) {
  memory.conversation.push({ question, answer: replyText, audio: replyAudio || null, at: new Date().toISOString() });
  memory.entry = entry;
  memory.followUp = followUp;
  memory.versions.push({ entry, followUp, at: new Date().toISOString(), reason: 'reply' });
  return memory;
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// tool_1 compose: (r41 + r28* + r40*) -> r44 (multimodal story page)
export function tool1_composeStoryPage(story, memories, imageSrc = (m) => `/media/${m.photo}`) {
  const byId = new Map(memories.map((m) => [m.id, m]));
  const usedIds = new Set();
  const blocks = story.story.split(/\n+/).map((line) => {
    const mk = line.trim().match(/^\[\[photo:([^\]]+)\]\]$/);
    if (mk) {
      const m = byId.get(mk[1].trim());
      if (!m?.photo) return '';
      usedIds.add(m.id);
      return `<figure><img src="${esc(imageSrc(m))}" alt=""><figcaption>${esc(m.moment.photoCaption)} — ${esc(new Date(m.moment.time).toLocaleDateString())}</figcaption></figure>`;
    }
    const text = line.replace(/\[\[photo:[^\]]+\]\]/g, '').trim();
    return text ? `<p>${esc(text)}</p>` : '';
  });
  // memories of the selected themes whose photo was not placed by the story go in a gallery
  const rest = (story.memoryIds || []).map((id) => byId.get(id)).filter((m) => m?.photo && !usedIds.has(m.id));
  const gallery = rest.length ? `<section class="gallery">${rest.map((m) => `<figure><img src="${esc(imageSrc(m))}" alt=""><figcaption>${esc(m.moment.photoCaption)}</figcaption></figure>`).join('')}</section>` : '';
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(story.title)}</title>
<style>body{font-family:Georgia,serif;max-width:720px;margin:40px auto;padding:0 20px;color:#2b2622;background:#fbf8f3;line-height:1.65}
h1{font-size:2.2em;margin-bottom:.2em}.themes{color:#8a7f73;font-style:italic;margin-top:0}
figure{margin:28px 0}img{width:100%;border-radius:6px;box-shadow:0 2px 10px #0002}figcaption{font-size:.85em;color:#776;margin-top:6px}
.gallery{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:12px;border-top:1px solid #ddd;margin-top:30px}</style></head>
<body><h1>${esc(story.title)}</h1><p class="themes">${esc((story.themes || []).map((t) => t.title).join(' · '))}</p>
${blocks.join('\n')}${gallery}</body></html>`;
}
