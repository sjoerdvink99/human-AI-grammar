// P7 tool_3 evaluate: r9_1 (latest calibrated, unfiltered sample) + r20 (threshold) → r21 (safety verdict).
// Uses the *unfiltered* r9_1 on purpose (as in the design) so the guard reacts without smoothing delay.
import type { R9Sample, R20Threshold, R21Safety } from '../state';

export const CAUTION_FRACTION = 0.7;

export function evaluateSafety(r9_1: R9Sample[], r20: R20Threshold, confirm = 2): R21Safety {
  if (!r9_1.length) return 'safe';
  // require `confirm` consecutive readings above threshold for 'danger' so single spikes don't trigger a retreat
  const recent = r9_1.slice(-confirm);
  if (recent.length === confirm && recent.every((s) => s.value >= r20)) return 'danger';
  const last = r9_1[r9_1.length - 1].value;
  if (last >= r20 * CAUTION_FRACTION) return 'caution';
  return 'safe';
}
