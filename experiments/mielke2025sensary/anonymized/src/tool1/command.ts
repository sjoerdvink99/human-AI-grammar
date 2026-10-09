// P1 tool_1 translate: r6 (planned path) → r7 (robot command record).
import type { R5Mode, R6Path, R7Command } from '../state';

const SPEED: Record<R5Mode, number> = { direct: 1.2, planned: 1.2, survey: 0.8 };
let nextId = 1;

export function pathToCommand(r6: R6Path, mode: R5Mode): R7Command {
  return {
    id: nextId++,
    type: 'follow_path',
    mode,
    waypoints: r6.map((p) => ({ x: round2(p.x), y: round2(p.y) })),
    speed: SPEED[mode],
  };
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}
