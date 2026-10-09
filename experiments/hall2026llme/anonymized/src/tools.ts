// Deterministic [tool …] steps from design.json. No model calls here.
import type { AnalogyRecord, AnnotatedRecord, Candidate, CandidateRaw, Explainer, Kept, RecordVersion } from "./schema";

let counter = 0;
export const uid = (p: string) => `${p}_${Date.now().toString(36)}_${(counter++).toString(36)}`;

/** Render an r10 record as plain language (used for r6 items and r14). */
export function recordToText(r: AnalogyRecord): string {
  const maps = r.mappings.map((m) => `• ${m.source} ↔ ${m.target}`).join("\n");
  return `${r.title}\n\n${r.explanation}\n\nMappings:\n${maps}\n\nWhere it breaks down: ${r.limitations}`;
}

/** Turn the model's paired output into the r6* and r7* collections (kept paired). */
export function toCandidates(raw: CandidateRaw[]): Candidate[] {
  return raw.map((c) => ({
    id: uid("cand"),
    text: recordToText(c.record),
    critique: c.critique,
    record: c.record,
    status: "queued",
  }));
}

/**
 * P3 [tool select]: r6* + r7* → r8 + r9 + r10.
 * Picks the next queued candidate in order and lifts its structured record out.
 */
export function selectNextCandidate(
  candidates: Candidate[],
): { id: string; current: string; currentCritique: string; record: AnalogyRecord } | null {
  const next = candidates.find((c) => c.status === "queued");
  if (!next) return null;
  return {
    id: next.id,
    current: next.text, // r8
    currentCritique: next.critique, // r9
    record: structuredClone(next.record), // r10_1
  };
}

/**
 * P3 [tool compose]: r10 + r11 + r12 (+ context) → r10_2 + r13.
 * r10_2 is the record annotated with this round's feedback; r13 is the revision instruction.
 */
export function composeRefinement(args: {
  record: AnalogyRecord;
  rating: number;
  instruction: string;
  history: RecordVersion[];
}): { annotated: AnnotatedRecord; refinePrompt: string } {
  const instruction = args.instruction.trim();
  const annotated: AnnotatedRecord = {
    record: args.record,
    feedback: { rating: args.rating, instruction },
    history: args.history,
  };
  const ratingWord = ["", "poor", "weak", "okay", "good", "excellent"][args.rating] ?? "unrated";
  const lines = [
    `The reviewer rated the current version ${args.rating}/5 (${ratingWord}).`,
    instruction ? `Reviewer instruction: ${instruction}` : "The reviewer gave no specific instruction; improve clarity and accuracy.",
  ];
  if (args.history.length > 0) {
    lines.push(
      "Earlier rounds (oldest first):",
      ...args.history.map(
        (h, i) =>
          `  Round ${i + 1}: "${h.record.title}" rated ${h.rating ?? "?"}/5` +
          (h.instruction ? `, instruction: ${h.instruction}` : ""),
      ),
    );
  }
  if (args.rating >= 4) lines.push("Keep what works; make targeted changes only.");
  else if (args.rating <= 2) lines.push("Substantial revision is acceptable, including a different framing within the same source domain.");
  return { annotated, refinePrompt: lines.join("\n") };
}

/** P3 [tool compose]: r14 → r15* (append to the kept collection, no duplicates). */
export function addToKept(kept: Kept[], chosen: string): Kept[] {
  const text = chosen.trim();
  if (!text || kept.some((k) => k.text === text)) return kept;
  return [...kept, { id: uid("kept"), text }];
}

// ---------- P4 [tool compose]: r3 + r16 → r17 (poster, SVG) ----------

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Greedy word wrap by character budget (deterministic, font-agnostic). */
export function wrap(text: string, maxChars: number): string[] {
  const out: string[] = [];
  for (const para of text.split(/\n+/)) {
    const words = para.split(/\s+/).filter(Boolean);
    let line = "";
    for (const w of words) {
      if ((line + " " + w).trim().length > maxChars) {
        if (line) out.push(line);
        line = w;
      } else line = (line + " " + w).trim();
    }
    if (line) out.push(line);
    out.push("");
  }
  while (out.length && out[out.length - 1] === "") out.pop();
  return out;
}

export function renderPoster(overview: string, explainer: Explainer): string {
  const W = 900;
  const pad = 56;
  const head = wrap(explainer.headline, 34);
  const ov = wrap(overview, 92);
  const body = wrap(explainer.body, 86);
  let y = pad + 40;
  const parts: string[] = [];
  for (const l of head) {
    parts.push(`<text x="${pad}" y="${y}" font-size="38" font-weight="700" fill="#14213d">${esc(l)}</text>`);
    y += 46;
  }
  y += 10;
  const ovTop = y;
  y += 50;
  const ovLines: string[] = [];
  for (const l of ov) {
    ovLines.push(`<text x="${pad + 20}" y="${y}" font-size="15" fill="#334" font-style="italic">${esc(l)}</text>`);
    y += 21;
  }
  parts.push(
    `<rect x="${pad}" y="${ovTop}" width="${W - 2 * pad}" height="${y - ovTop + 4}" rx="10" fill="#eef3fb"/>`,
    `<text x="${pad + 20}" y="${ovTop + 22}" font-size="12" letter-spacing="2" fill="#5a6b8c" font-weight="700">IN SHORT</text>`,
    ...ovLines,
  );
  y += 30;
  for (const l of body) {
    if (l) parts.push(`<text x="${pad}" y="${y}" font-size="17" fill="#1d1d1f">${esc(l)}</text>`);
    y += l ? 25 : 14;
  }
  const H = y + pad;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Georgia, 'Times New Roman', serif">`,
    `<rect width="${W}" height="${H}" fill="#fffdf7"/>`,
    `<rect x="0" y="0" width="${W}" height="10" fill="#fca311"/>`,
    ...parts,
    `<text x="${W - pad}" y="${H - 24}" font-size="11" fill="#999" text-anchor="end">Analogy Studio</text>`,
    `</svg>`,
  ].join("\n");
}
