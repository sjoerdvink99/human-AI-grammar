// Deterministic client-side tools (pure functions, also unit-tested in Node).

/**
 * Find the most recent fixation in a gaze trace: a run of consecutive points that stays
 * within `radius` (normalized units) of its centroid for at least `minDwellMs`.
 * @param {{x:number,y:number,t:number}[]} points sorted by t
 */
export function findFixation(points, { radius = 0.06, minDwellMs = 700 } = {}) {
  let best = null;
  let start = 0;
  for (let end = 0; end < points.length; end++) {
    // shrink window from the left until all points are within radius of the window centroid
    while (start < end) {
      const win = points.slice(start, end + 1);
      const cx = avg(win.map((p) => p.x)), cy = avg(win.map((p) => p.y));
      if (win.every((p) => Math.hypot(p.x - cx, p.y - cy) <= radius)) break;
      start++;
    }
    const dwell = points[end].t - points[start].t;
    if (dwell >= minDwellMs) {
      const win = points.slice(start, end + 1);
      best = { x: avg(win.map((p) => p.x)), y: avg(win.map((p) => p.y)), dwell_ms: Math.round(dwell), t_end: points[end].t };
    }
  }
  return best;
}

const avg = (a) => a.reduce((s, v) => s + v, 0) / (a.length || 1);

export function hitTest(x, y, detections) {
  const hits = detections.filter((d) => {
    const [bx, by, bw, bh] = d.bbox;
    return x >= bx && x <= bx + bw && y >= by && y <= by + bh;
  });
  // smallest containing box is the most specific object
  hits.sort((a, b) => a.bbox[2] * a.bbox[3] - b.bbox[2] * b.bbox[3]);
  return hits[0] || null;
}

function mentionedDetection(instruction, detections) {
  const text = ` ${String(instruction || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ')} `;
  const found = detections.filter((d) => d.label.split(/\s+/).some((w) => w.length > 2 && text.includes(` ${w}`)));
  found.sort((a, b) => b.label.length - a.label.length);
  return found[0] || null;
}

/**
 * [tool_2 select]: gaze_points* + object_detections* + user_instruction -> attention_event
 * Priority: an object the user names in speech; otherwise the object under the latest gaze fixation.
 * Returns null if no attention event happened (the caller restarts the cycle).
 */
export function tool2SelectAttention(gazePoints, detections, instruction, opts = {}) {
  if (!detections?.length) return null;
  const fixation = findFixation(gazePoints, opts);
  const named = instruction ? mentionedDetection(instruction, detections) : null;
  const fixated = fixation ? hitTest(fixation.x, fixation.y, detections) : null;
  const target = named || fixated;
  if (!target) return null;
  return {
    detection_id: target.id,
    label: target.label,
    bbox: target.bbox,
    trigger: named ? 'speech_reference' : 'gaze_dwell',
    dwell_ms: fixated && fixated.id === target.id ? fixation.dwell_ms : 0,
    fixation: fixation ? { x: +fixation.x.toFixed(3), y: +fixation.y.toFixed(3) } : null,
    instruction: instruction || '',
  };
}

/** Summarise gaze during the reaction window relative to the attended object / AR callout. */
export function gazeStats(points, bbox, calloutBox) {
  const inside = (p, b) => b && p.x >= b[0] && p.x <= b[0] + b[2] && p.y >= b[1] && p.y <= b[1] + b[3];
  const n = points.length || 1;
  let travel = 0;
  for (let i = 1; i < points.length; i++) travel += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  return {
    samples: points.length,
    on_object_ratio: +(points.filter((p) => inside(p, bbox)).length / n).toFixed(2),
    on_callout_ratio: +(points.filter((p) => inside(p, calloutBox)).length / n).toFixed(2),
    gaze_travel: +travel.toFixed(2),
  };
}
