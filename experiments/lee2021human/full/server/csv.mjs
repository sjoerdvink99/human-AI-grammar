// tool: CSV parsing for uploaded motions and annotations.
import { MOTION_COLUMNS } from './kinematics.mjs';

export function parseCsv(text) {
  const lines = String(text).replace(/\r/g, '').split('\n').filter((l) => l.trim());
  if (lines.length < 2) throw new Error('CSV needs a header and at least one row');
  const columns = lines[0].split(',').map((c) => c.trim());
  const rows = lines.slice(1).map((l, i) => {
    const cells = l.split(',').map((c) => c.trim());
    if (cells.length !== columns.length) throw new Error(`CSV row ${i + 2} has ${cells.length} cells, expected ${columns.length}`);
    return cells;
  });
  return { columns, rows };
}

const num = (v, where) => {
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`${where}: "${v}" is not a number`);
  return n;
};

/** One side's motion: columns t,<joint>_x,_y,_z… */
export function motionFromCsv(text) {
  const { columns, rows } = parseCsv(text);
  for (const c of MOTION_COLUMNS) if (!columns.includes(c)) throw new Error(`motion CSV is missing column ${c}`);
  const idx = MOTION_COLUMNS.map((c) => columns.indexOf(c));
  const out = rows.map((r, i) => idx.map((j) => num(r[j], `row ${i + 2}`)));
  const dt = out.length > 1 ? out[1][0] - out[0][0] : 1 / 30;
  return { fps: Math.round(1 / dt), columns: [...MOTION_COLUMNS], rows: out };
}

/** Training motions: columns recording_id,side,t,<joint>_x… with side ∈ affected|unaffected. */
export function trainingMotionsFromCsv(text) {
  const { columns, rows } = parseCsv(text);
  const ri = columns.indexOf('recording_id'), si = columns.indexOf('side');
  if (ri < 0 || si < 0) throw new Error('training motion CSV needs recording_id and side columns');
  const groups = new Map();
  for (const r of rows) {
    if (!['affected', 'unaffected'].includes(r[si])) throw new Error(`side must be affected or unaffected, got ${r[si]}`);
    const key = `${r[ri]}|${r[si]}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  const motionCols = columns.filter((_, i) => i !== ri && i !== si);
  return [...groups].map(([key, rs]) => {
    const [recording_id, side] = key.split('|');
    const csv = [motionCols.join(','), ...rs.map((r) => r.filter((_, i) => i !== ri && i !== si).join(','))].join('\n');
    return { recording_id, side, motion: motionFromCsv(csv) };
  });
}

/** Annotations: recording_id,range_of_motion,smoothness,compensation with scores 0–2. */
export function annotationsFromCsv(text) {
  const { columns, rows } = parseCsv(text);
  const need = ['recording_id', 'range_of_motion', 'smoothness', 'compensation'];
  for (const c of need) if (!columns.includes(c)) throw new Error(`annotation CSV is missing column ${c}`);
  return {
    columns: need,
    rows: rows.map((r, i) => need.map((c, k) => {
      const v = r[columns.indexOf(c)];
      if (k === 0) return v;
      const n = num(v, `annotation row ${i + 2}`);
      if (![0, 1, 2].includes(n)) throw new Error(`annotation row ${i + 2}: ${c} must be 0, 1 or 2`);
      return n;
    })),
  };
}

export function motionToCsv(motion) {
  return [motion.columns.join(','), ...motion.rows.map((r) => r.join(','))].join('\n');
}
