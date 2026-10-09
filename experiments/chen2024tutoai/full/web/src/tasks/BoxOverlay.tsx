import type { Box } from '../types';

export function BoxOverlay({ box, className = '' }: { box: Box; className?: string }) {
  return (
    <div
      className={'box-overlay ' + className}
      style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` }}
    />
  );
}
