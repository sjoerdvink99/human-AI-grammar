// tool_7 compose: build 1280×720 frames (r32, r35) and the final video sequence (r36).
import { overlayFor, escapeXml } from "../components/ChartPlayer";
import type { AnimatedChart, Frame, FinalVideo, Illustration, Outline, Placement } from "../../shared/types";
import { FRAME_H, FRAME_W } from "./layout";

export const innerSvg = (svg: string) => svg.replace(/^[\s\S]*?<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");

export function wrapText(text: string, maxChars: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const w of text.split(/\s+/).filter(Boolean)) {
    if ((line + " " + w).trim().length > maxChars && line) { lines.push(line); line = w; } else line = (line + " " + w).trim();
  }
  if (line) lines.push(line);
  return lines;
}

const textBlock = (lines: string[], x: number, y: number, size: number, color: string, weight = 400) =>
  `<text x="${x}" y="${y}" font-family="Helvetica, Arial, sans-serif" font-size="${size}" font-weight="${weight}" fill="${color}">${lines
    .map((l, i) => `<tspan x="${x}" dy="${i === 0 ? 0 : size * 1.3}">${escapeXml(l)}</tspan>`)
    .join("")}</text>`;

const place = (p: Placement, content: string) =>
  `<svg x="${p.x}" y="${p.y}" width="${p.width}" height="${p.height}" viewBox="${p.viewBox.x} ${p.viewBox.y} ${p.viewBox.width} ${p.viewBox.height}" preserveAspectRatio="xMidYMid meet" overflow="hidden">${content}</svg>`;

const frameSvg = (bg: string, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${FRAME_W}" height="${FRAME_H}" viewBox="0 0 ${FRAME_W} ${FRAME_H}"><rect width="${FRAME_W}" height="${FRAME_H}" fill="${bg}"/>${body}</svg>`;

export const readingTime = (text: string) => Math.max(3, Math.min(10, text.split(/\s+/).length / 2.5));

/** [tool_7 compose] r11* + r7 + r31* (+ r29 cut-outs) → r32*: one frame per illustrated section. */
export function tool7ComposeIllustrationFrames(illustrations: Illustration[], cutouts: string[], placements: Placement[], outline: Outline, bg = "#fdf8ef"): Frame[] {
  return illustrations.map((ill, i) => {
    const section = outline.sections.find((s) => s.id === ill.sectionId);
    const p = placements[i];
    const left = p.x < FRAME_W / 2;
    const tx = left ? 660 : 80;
    const heading = textBlock(wrapText(section?.heading ?? "", 26), tx, 200, 40, "#1f2937", 700);
    const caption = textBlock(wrapText(section?.text ?? "", 46).slice(0, 9), tx, 290, 22, "#374151");
    return {
      id: `f-${ill.id}`,
      kind: "illustration",
      sectionId: ill.sectionId,
      svg: frameSvg(bg, place(p, innerSvg(cutouts[i])) + heading + caption),
      duration: readingTime(section?.text ?? ""),
      caption: section?.heading ?? "",
    };
  });
}

/** [tool_7 compose] r33 + r34* (+ r28 timeline) → r35*: one frame per narration segment with its animation's end state. */
export function tool7ComposeChartFrames(foreground: string, regions: Placement[], chart: AnimatedChart, bg = "#ffffff"): Frame[] {
  const inner = innerSvg(foreground);
  return chart.timeline.map((seg, i) => {
    const { overlay } = overlayFor(seg.animation === "zoom" ? { ...seg, animation: "highlight" } : seg, 5, chart.width, chart.height);
    const caption = textBlock(wrapText(seg.text, 90).slice(0, 3), 80, 610, 24, "#111827");
    return {
      id: `c-${i}`,
      kind: "chart",
      svg: frameSvg(bg, place(regions[i], inner + overlay) + caption),
      duration: seg.duration,
      audioUrl: seg.audioUrl,
      caption: seg.text,
    };
  });
}

/** [tool_7 compose] r32* + r35* → r36: illustration frames in outline order, chart frames after the first data section. */
export function tool7ComposeVideo(illustrationFrames: Frame[], chartFrames: Frame[], outline: Outline): FinalVideo {
  const frames: Frame[] = [];
  const dataIdx = outline.sections.findIndex((s) => s.role === "data");
  const insertAfter = dataIdx >= 0 ? dataIdx : Math.floor(outline.sections.length / 2);
  let inserted = false;
  outline.sections.forEach((s, i) => {
    frames.push(...illustrationFrames.filter((f) => f.sectionId === s.id));
    if (i === insertAfter) { frames.push(...chartFrames); inserted = true; }
  });
  if (!inserted) frames.push(...chartFrames);
  return { width: FRAME_W, height: FRAME_H, frames, total: frames.reduce((s, f) => s + f.duration, 0) };
}
