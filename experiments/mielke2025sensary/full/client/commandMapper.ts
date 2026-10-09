// Process 1, tool_1 translate: dummy_probe_pose_1 → robot_command_1
import type { Pose, RobotCommand } from '../shared/types';

export const COMMAND_LIMITS = { maxLinVel: 80, maxAngVel: 1.2 };

export function toRobotCommand(dummy: Pose, seq: number, t = Date.now()): RobotCommand {
  return {
    seq,
    target: { position: { ...dummy.position }, orientation: { ...dummy.orientation } },
    maxLinVel: COMMAND_LIMITS.maxLinVel,
    maxAngVel: COMMAND_LIMITS.maxAngVel,
    t,
  };
}
