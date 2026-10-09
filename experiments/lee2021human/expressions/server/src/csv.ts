// [tool] CSV parsing for uploaded motion recordings and annotations.
import { DIMENSIONS, JOINTS, Joint, Motion, QualityLabel, Side, TrainingAnnotation, Vec3 } from "./types.ts";

export function parseCsv(text: string): Record<string, string>[] {
  const lines = text.replace(/\r/g, "").split("\n").filter((l) => l.trim());
  if (lines.length < 2) throw new Error("CSV needs a header and at least one row");
  const header = lines[0].split(",").map((h) => h.trim().toLowerCase());
  return lines.slice(1).map((l) => {
    const cells = l.split(",");
    return Object.fromEntries(header.map((h, i) => [h, (cells[i] ?? "").trim()]));
  });
}

/** Motion CSV: columns t (seconds, optional) and <joint>_x, <joint>_y, <joint>_z for every joint. */
export function motionFromRows(rows: Record<string, string>[], side: Side): Motion {
  for (const j of JOINTS) for (const a of ["x", "y", "z"]) if (!(`${j}_${a}` in rows[0])) throw new Error(`Motion CSV is missing column ${j}_${a}`);
  const frames = rows.map((r, i) => {
    const f = {} as Record<Joint, Vec3>;
    for (const j of JOINTS) {
      const v = ["x", "y", "z"].map((a) => Number(r[`${j}_${a}`])) as Vec3;
      if (v.some((x) => !Number.isFinite(x))) throw new Error(`Row ${i + 2}: non-numeric value for ${j}`);
      f[j] = v;
    }
    return f;
  });
  let fps = 30;
  if ("t" in rows[0] && rows.length > 1) {
    const dt = (Number(rows[rows.length - 1].t) - Number(rows[0].t)) / (rows.length - 1);
    if (dt > 0) fps = Math.round(1 / dt);
  }
  return { side, fps, frames };
}

export function motionToCsv(m: Motion): string {
  const header = ["t", ...JOINTS.flatMap((j) => ["x", "y", "z"].map((a) => `${j}_${a}`))].join(",");
  const rows = m.frames.map((f, i) => [(i / m.fps).toFixed(3), ...JOINTS.flatMap((j) => f[j])].join(","));
  return [header, ...rows].join("\n");
}

export function annotationsFromCsv(text: string): TrainingAnnotation[] {
  return parseCsv(text).map((r, i) => {
    if (!r.session_id) throw new Error(`Annotations row ${i + 2}: missing session_id`);
    const a = { session_id: r.session_id } as TrainingAnnotation;
    for (const d of DIMENSIONS) {
      const v = (r[d] ?? "").toLowerCase();
      const label: QualityLabel | null = v === "normal" || v === "1" ? "normal" : v === "impaired" || v === "0" ? "impaired" : null;
      if (!label) throw new Error(`Annotations row ${i + 2}: ${d} must be normal/impaired`);
      a[d] = label;
    }
    return a;
  });
}
