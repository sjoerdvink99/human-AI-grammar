// tool_4 game logic: game_state_1 creation (part of tool_4 translate) and tool_4 execute.
import { AFFORDANCE_VERBS, CLASS_AFFORDANCES, modelHeight } from './library.js';
import { dist2D } from './geometry.js';

export const INTERACT_RANGE = 1.4;   // metres between player and proxy for an interaction
export const COLLECT_RANGE = 0.7;    // metres to pick up a collectible by walking to it
export const ANCHOR_RANGE = 1.5;     // max distance between a detection and the proxy it re-anchors
export const ANCHOR_BLEND = 0.5;     // how far a proxy moves toward a detected pose per update

/** Verb for the primary affordance of a proxy ("Sit on", "Open", …). */
export function AFFORDANCE_VERBS_FOR(def) {
  return AFFORDANCE_VERBS[def.affordances[0]] || 'Touch';
}

/**
 * Build the initial game_state from virtual_scene.
 * @param {{proxies: any[]}} scene
 * @param {(id:string)=>any} resolve  proxyId -> proxy definition
 */
export function createGameState(scene, resolve) {
  const tasks = [];
  const collectibles = [];
  for (const placed of scene.proxies) {
    const def = resolve(placed.proxyId);
    if (!def) continue;
    if (def.category === 'game_object') {
      collectibles.push({ id: `c-${placed.uid}`, kind: def.id, position: { ...placed.position }, hidden: false, collected: false, sourceUid: placed.uid });
      continue;
    }
    if (def.category !== 'interactable') continue;
    tasks.push({ id: placed.uid, label: `${AFFORDANCE_VERBS_FOR(def)} the ${def.name.toLowerCase()}`, done: false, verified: false });
    const top = modelHeight(def.parts) * (placed.scale || 1);
    if (def.affordances.includes('contain') || def.affordances.includes('open')) {
      collectibles.push({ id: `h-${placed.uid}`, kind: 'gem', position: { x: placed.position.x, y: placed.position.y + top + 0.05, z: placed.position.z }, hidden: true, collected: false, sourceUid: placed.uid });
    } else if (def.affordances.includes('support')) {
      collectibles.push({ id: `s-${placed.uid}`, kind: 'coin', position: { x: placed.position.x, y: placed.position.y + top, z: placed.position.z }, hidden: false, collected: false, sourceUid: placed.uid });
    }
  }
  return {
    tasks,
    collectibles,
    collected: 0,
    totalCollectibles: collectibles.length,
    score: 0,
    interactions: [],
    anchors: {},
    log: ['Entered the virtual world.'],
    startedAt: Date.now(),
    finished: tasks.length + collectibles.length === 0,
  };
}

/**
 * tool_4 execute: (game_state, player_action, object_poses) -> game_state' (+ proxy re-anchoring).
 * @param {object} state         current game_state
 * @param {{position:{x:number,z:number}, action:'move'|'interact', targetUid?:string}} action player_action
 * @param {{label:string, position:{x:number,y:number,z:number}}[]} poses object_poses (may be empty)
 * @param {{proxies:any[]}} scene virtual scene (positions of proxies)
 * @param {(id:string)=>any} resolve
 * @returns {{state:object, anchorUpdates:{uid:string, position:object}[], events:string[]}}
 */
export function stepGame(state, action, poses, scene, resolve) {
  const next = structuredClone(state);
  const events = [];
  const anchorUpdates = [];
  const matchedUids = new Set();

  // 1. Re-anchor proxies to the physical objects the detector found.
  for (const pose of poses || []) {
    const affs = CLASS_AFFORDANCES[pose.label] || [];
    let best = null;
    for (const placed of scene.proxies) {
      const def = resolve(placed.proxyId);
      if (!def || def.category !== 'interactable') continue;
      const sameClass = placed.mappedClass ? placed.mappedClass === pose.label : def.affordances.some((a) => affs.includes(a));
      if (!sameClass) continue;
      const d = dist2D(placed.position, pose.position);
      if (d <= ANCHOR_RANGE && (!best || d < best.d)) best = { placed, d };
    }
    if (!best) continue;
    matchedUids.add(best.placed.uid);
    const p = best.placed.position;
    const position = {
      x: p.x + (pose.position.x - p.x) * ANCHOR_BLEND,
      y: p.y,
      z: p.z + (pose.position.z - p.z) * ANCHOR_BLEND,
    };
    next.anchors[best.placed.uid] = position;
    anchorUpdates.push({ uid: best.placed.uid, position });
    if (best.d > 0.15) events.push(`Re-anchored ${resolve(best.placed.proxyId).name} to the detected ${pose.label} (${best.d.toFixed(2)} m).`);
  }

  // 2. Interaction with a proxy (passive haptics: the player touches the physical object).
  if (action?.action === 'interact' && action.targetUid) {
    const task = next.tasks.find((t) => t.id === action.targetUid);
    const verified = matchedUids.has(action.targetUid);
    next.interactions.push({ uid: action.targetUid, at: Date.now(), verified });
    if (task && !task.done) {
      task.done = true;
      task.verified = verified;
      next.score += verified ? 150 : 100;
      events.push(`${task.label}: done${verified ? ' (physical object confirmed)' : ''}.`);
    }
    for (const c of next.collectibles) {
      if (c.sourceUid === action.targetUid && c.hidden) {
        c.hidden = false;
        events.push('Something appeared!');
      }
    }
  }

  // 3. Walking over collectibles collects them.
  if (action?.position) {
    for (const c of next.collectibles) {
      if (c.collected || c.hidden) continue;
      if (dist2D(c.position, action.position) <= COLLECT_RANGE) {
        c.collected = true;
        next.collected += 1;
        next.score += 50;
        events.push(`Collected a ${c.kind}.`);
      }
    }
  }

  const wasFinished = next.finished;
  next.finished = next.tasks.every((t) => t.done) && next.collected === next.totalCollectibles;
  if (next.finished && !wasFinished) {
    next.finishedAt = Date.now();
    events.push('All tasks complete!');
  }
  next.log = [...next.log, ...events].slice(-30);
  return { state: next, anchorUpdates, events };
}

/** The interactable proxy the player is facing and near enough to touch, if any. */
export function findInteractionTarget(playerPos, heading, scene, resolve) {
  let best = null;
  for (const placed of scene.proxies) {
    const def = resolve(placed.proxyId);
    if (!def || def.category !== 'interactable') continue;
    const dx = placed.position.x - playerPos.x;
    const dz = placed.position.z - playerPos.z;
    const d = Math.hypot(dx, dz);
    if (d > INTERACT_RANGE) continue;
    // facing direction for heading (yaw) is (-sin, -cos)
    const facing = d < 0.3 ? 1 : (-Math.sin(heading) * dx - Math.cos(heading) * dz) / d;
    if (facing < 0.3) continue;
    if (!best || d < best.d) best = { placed, def, d };
  }
  return best;
}
