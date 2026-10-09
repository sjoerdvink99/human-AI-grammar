// tool_2: the game engine. Executes a package (r12) into a play transcript (r13),
// composes transcript lines, selects rule outcomes (r26) and composes dialogue turns (r22).
import { randomUUID } from 'node:crypto';

export function sceneOf(pkg, id) {
  return pkg.scenes.find((s) => s.id === id);
}

/** tool_2 compose: append a line to the transcript r13. */
export function appendLine(session, { speaker, kind, text, meta }) {
  const line = {
    id: randomUUID().slice(0, 8),
    t: new Date().toISOString(),
    sceneId: session.sceneId,
    speaker,
    kind, // narration | player | dialogue | action | system
    text: String(text || '').trim(),
  };
  if (meta) line.meta = meta;
  session.transcript.push(line);
  return line;
}

/** tool_2 execute: start running the package. */
export function startSession(pkg) {
  if (!pkg || !pkg.scenes?.length) throw new Error('compile a game with at least one scene first');
  const start = pkg.startSceneId || pkg.scenes[0].id;
  const session = {
    id: `s-${Date.now().toString(36)}`,
    title: pkg.title,
    packageCompiledAt: pkg.compiledAt,
    startedAt: new Date().toISOString(),
    sceneId: start,
    inventory: [],
    flags: [],
    visited: [],
    ended: false,
    needsNarration: true,
    dialogue: null, // r22
    transcript: [], // r13
  };
  enterScene(session, pkg, start);
  return session;
}

export function enterScene(session, pkg, sceneId) {
  const scene = sceneOf(pkg, sceneId);
  if (!scene) throw new Error(`unknown scene ${sceneId}`);
  session.sceneId = sceneId;
  if (!session.visited.includes(sceneId)) session.visited.push(sceneId);
  session.dialogue = null;
  session.needsNarration = true;
  if (scene.isEnding) session.ended = true;
  appendLine(session, { speaker: 'Game', kind: 'system', text: `You enter: ${scene.title}.` });
  return scene;
}

/**
 * tool_2 select: decide the categorical outcome r26 for an interaction request r25
 * from the author's rules. The model never decides outcomes; it only narrates them.
 */
export function selectOutcome(pkg, session, r25) {
  const scene = sceneOf(pkg, session.sceneId);
  if (r25.exitTo) {
    const exit = scene.exits.find((e) => e.to === r25.exitTo);
    if (!exit) return { outcome: 'nothing', reason: 'there is no such way onward' };
    return { outcome: 'goto', target: exit.to, reason: exit.label };
  }
  const obj = scene.objects.find((o) => o.id === r25.objectId);
  if (!obj) return { outcome: 'nothing', reason: 'there is no such object here' };
  const verb = String(r25.verb || '').toLowerCase().trim();
  const rule = obj.interactions.find((i) => i.verb === verb);
  if (!rule) return { outcome: 'nothing', object: obj, reason: `nothing happens when you ${verb} it` };
  if (rule.requires && !session.inventory.includes(rule.requires)) {
    return { outcome: 'fail', object: obj, rule, reason: `requires ${rule.requires}` };
  }
  if (rule.outcome === 'take' && session.inventory.includes(obj.name)) {
    return { outcome: 'nothing', object: obj, rule, reason: 'already taken' };
  }
  return { outcome: rule.outcome, object: obj, rule, target: rule.target, reason: rule.text };
}

/** Apply engine side effects of an outcome (inventory, flags, scene change). */
export function applyOutcome(session, pkg, sel) {
  if (sel.outcome === 'take' && sel.object) session.inventory.push(sel.object.name);
  if (sel.outcome === 'reveal' && sel.object) session.flags.push(`${sel.object.name}:revealed`);
  if (sel.outcome === 'goto' && sel.target) return { moved: true, scene: enterScene(session, pkg, sel.target) };
  return { moved: false };
}

/** tool_2 compose: dialogue turn record r22 from the chosen line r21. */
export function composeDialogueTurn(session, character, r21) {
  const prev = session.dialogue && session.dialogue.characterId === character.id ? session.dialogue.history : [];
  session.dialogue = {
    characterId: character.id,
    name: character.name,
    playerLine: r21,
    history: [...prev, { speaker: 'Player', text: r21 }],
  };
  return session.dialogue;
}

export function recentTranscript(session, n = 12) {
  return session.transcript
    .slice(-n)
    .map((l) => `${l.speaker}: ${l.text}`)
    .join('\n');
}
