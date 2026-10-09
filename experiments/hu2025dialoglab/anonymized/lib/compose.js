// tool_1 compose: builder state (r8*, r9, r10*) -> scene prompts (r11*) -> game package (r12).

export const OUTCOMES = ['success', 'fail', 'reveal', 'take', 'goto', 'nothing'];

function sceneRecord(project, sceneId) {
  return (project.r10 || []).find((r) => r.sceneId === sceneId) || {};
}

const trim = (t) => String(t || '').trim().replace(/[.\s]+$/, '');

function exitsOf(project, sceneId) {
  const scenes = project.r8 || [];
  return (project.r9?.edges || [])
    .filter((e) => e.from === sceneId && scenes.some((s) => s.id === e.to))
    .map((e) => ({ to: e.to, label: e.label || `To ${scenes.find((s) => s.id === e.to)?.name || e.to}` }));
}

/** r11*: one narrator instruction per scene, deterministic text built from r8, r9, r10. */
export function composeScenePrompts(project) {
  const scenes = project.r8 || [];
  return scenes.map((scene) => {
    const rec = sceneRecord(project, scene.id);
    const chars = (scene.characters || []).map((c) => `${c.name} (${trim(c.persona) || 'no persona given'})`);
    const objs = (scene.objects || []).map((o) => `${o.name}${o.description ? ` — ${trim(o.description)}` : ''}`);
    const exits = exitsOf(project, scene.id).map((e) => `${e.label} → ${scenes.find((s) => s.id === e.to)?.name || e.to}`);
    const lines = [
      `Scene: ${rec.title || scene.name}.`,
      rec.setting ? `Setting: ${rec.setting}` : null,
      rec.mood ? `Mood: ${rec.mood}.` : null,
      rec.goal ? `Player goal here: ${rec.goal}` : null,
      chars.length ? `Characters present: ${chars.join('; ')}.` : 'No characters are present.',
      objs.length ? `Notable objects: ${objs.join('; ')}.` : null,
      exits.length ? `Ways onward: ${exits.join('; ')}.` : rec.isEnding ? 'This is an ending of the story.' : null,
    ];
    return { sceneId: scene.id, text: lines.filter(Boolean).join('\n') };
  });
}

/** r12: the compiled, self-contained game package. */
export function composePackage(project, assetIndex = {}) {
  const scenes = project.r8 || [];
  const prompts = composeScenePrompts(project);
  const start = (project.r10 || []).find((r) => r.isStart && scenes.some((s) => s.id === r.sceneId));
  const src = (id) => assetIndex[id] || null;
  return {
    title: project.title || 'Untitled story',
    startSceneId: start ? start.sceneId : scenes[0]?.id || null,
    compiledAt: new Date().toISOString(),
    scenes: scenes.map((scene) => {
      const rec = sceneRecord(project, scene.id);
      return {
        id: scene.id,
        title: rec.title || scene.name,
        background: src(scene.backgroundId),
        placements: (scene.placements || []).map((p) => ({ id: p.id, src: src(p.assetId), x: p.x, y: p.y, w: p.w, h: p.h })),
        characters: (scene.characters || []).map((c) => ({ id: c.placementId, name: c.name, persona: c.persona || '', voice: c.voice || '' })),
        objects: (scene.objects || []).map((o) => ({
          id: o.placementId,
          name: o.name,
          description: o.description || '',
          interactions: (o.interactions || []).map((i) => ({
            verb: String(i.verb || '').toLowerCase().trim(),
            outcome: OUTCOMES.includes(i.outcome) ? i.outcome : 'success',
            target: i.target || '',
            requires: i.requires || '',
            text: i.text || '',
          })),
        })),
        exits: exitsOf(project, scene.id),
        setting: rec.setting || '',
        goal: rec.goal || '',
        mood: rec.mood || '',
        isEnding: !!rec.isEnding,
        prompt: prompts.find((p) => p.sceneId === scene.id)?.text || '',
      };
    }),
  };
}

/** Structural validation of r12 (used when the human modifies it in process 8). */
export function validatePackage(pkg) {
  const errors = [];
  if (!pkg || typeof pkg !== 'object') return ['package must be an object'];
  if (!Array.isArray(pkg.scenes)) errors.push('scenes must be an array');
  const ids = new Set((pkg.scenes || []).map((s) => s.id));
  if (pkg.startSceneId && !ids.has(pkg.startSceneId)) errors.push(`startSceneId "${pkg.startSceneId}" is not a scene`);
  for (const s of pkg.scenes || []) {
    if (!s.id) errors.push('every scene needs an id');
    for (const k of ['placements', 'characters', 'objects', 'exits']) if (!Array.isArray(s[k])) errors.push(`scene ${s.id}: ${k} must be an array`);
    for (const e of s.exits || []) if (!ids.has(e.to)) errors.push(`scene ${s.id}: exit to unknown scene "${e.to}"`);
    for (const o of s.objects || []) for (const i of o.interactions || []) {
      if (!OUTCOMES.includes(i.outcome)) errors.push(`object ${o.name}: unknown outcome "${i.outcome}"`);
      if (i.outcome === 'goto' && !ids.has(i.target)) errors.push(`object ${o.name}: goto target "${i.target}" is not a scene`);
    }
  }
  return errors;
}
