// tool_4: the game engine.
//   P3 [tool_4 translate]: virtual_scene + camera_feed -> player_view + game_state
//   P3 [tool_4 execute]:   game_state + player_action + object_poses -> game_state (next turn)
import type { GameEntity, GameState, ObjectPose, PlayerAction, ProxyAsset, VirtualScene } from '../../shared/types.ts';
import { poseContains } from './poses.ts';

export const START_LIVES = 3;

export function translateScene(scene: VirtualScene, library: ProxyAsset[]): GameState {
  const byId = new Map(library.map((a) => [a.id, a]));
  const entities: GameEntity[] = scene.placements.flatMap((p) => {
    const a = byId.get(p.assetId);
    if (!a) return [];
    return [{
      uid: p.uid, assetId: a.id, name: a.name, behaviour: a.behaviour, points: a.points,
      x: p.x, y: p.y, scale: p.scale, rotation: p.rotation, alive: true, anchorTrackId: null,
    }];
  });
  return {
    entities, tracks: [], turn: 0, score: 0, lives: START_LIVES, collected: [],
    reachedGoal: false, status: 'playing',
    events: [entities.length ? `Game started with ${entities.length} proxies. Tap a physical object to touch it.` : 'The virtual scene is empty — place proxies in an authoring mode first.'],
  };
}

/** Sprite hit box: square of side scale (frame-width units) centred on x,y. aspect = frame width/height. */
export function entityContains(e: GameEntity, x: number, y: number, aspect: number) {
  return Math.abs(x - e.x) <= e.scale / 2 && Math.abs(y - e.y) <= (e.scale * aspect) / 2;
}

export function executeTurn(state: GameState, action: PlayerAction, poses: ObjectPose[], aspect: number): GameState {
  if (state.status !== 'playing') return state;
  const events: string[] = [];
  const byTrack = new Map(poses.map((p) => [p.trackId, p]));

  // 1. proxies follow the physical objects they are anchored to; unanchored ones try to anchor
  const entities = state.entities.map((e) => {
    if (!e.alive) return e;
    const n = { ...e };
    const anchor = n.anchorTrackId ? byTrack.get(n.anchorTrackId) : undefined;
    if (anchor) {
      n.x = clamp(n.x + anchor.dx);
      n.y = clamp(n.y + anchor.dy);
      if (Math.hypot(anchor.dx, anchor.dy) > 0.02) events.push(`${n.name} moved with the ${anchor.label}.`);
    } else {
      const under = poses.filter((p) => poseContains(p, n.x, n.y)).sort((a, b) => a.w * a.h - b.w * b.h)[0];
      n.anchorTrackId = under?.trackId ?? null;
    }
    return n;
  });

  // 2. resolve the player's touch
  const touched = poses.filter((p) => poseContains(p, action.x, action.y)).sort((a, b) => a.w * a.h - b.w * b.h)[0];
  const hit = [...entities].reverse().find((e) => e.alive && entityContains(e, action.x, action.y, aspect));
  let { score, lives, reachedGoal } = state;
  const collected = [...state.collected];

  if (hit && touched) {
    const e = entities.find((x) => x.uid === hit.uid)!;
    switch (e.behaviour) {
      case 'collect':
        e.alive = false;
        score += e.points;
        collected.push(e.uid);
        events.push(`Collected ${e.name} on the ${touched.label} (+${e.points}).`);
        break;
      case 'hazard':
        lives -= 1;
        events.push(`Ouch! The ${e.name} on the ${touched.label} costs a life.`);
        break;
      case 'goal': {
        const left = entities.filter((x) => x.alive && x.behaviour === 'collect').length;
        if (left === 0) {
          reachedGoal = true;
          score += e.points;
          events.push(`Reached the ${e.name}! (+${e.points})`);
        } else events.push(`The ${e.name} is sealed — ${left} treasure(s) left to collect.`);
        break;
      }
      default:
        events.push(`The ${e.name} is just decoration.`);
    }
  } else if (hit) {
    events.push(`The ${hit.name} has nothing physical under it — the tracker found no object at your touch.`);
  } else if (touched) {
    events.push(`You touched the ${touched.label}; no proxy is there.`);
  } else {
    events.push('Nothing there.');
  }

  const collectLeft = entities.filter((x) => x.alive && x.behaviour === 'collect').length;
  const hasGoal = entities.some((x) => x.behaviour === 'goal');
  let status: GameState['status'] = 'playing';
  if (lives <= 0) status = 'lost';
  else if (reachedGoal || (!hasGoal && collectLeft === 0 && collected.length > 0)) status = 'won';
  if (status === 'won') events.push('You win!');
  if (status === 'lost') events.push('Game over.');

  return {
    entities, tracks: poses, turn: state.turn + 1, score, lives, collected, reachedGoal, status,
    events: [...events, ...state.events].slice(0, 40),
  };
}

const clamp = (v: number) => Math.min(1, Math.max(0, v));
