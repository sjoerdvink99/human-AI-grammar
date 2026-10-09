// Deterministic tool steps (tool_1 select, tool_2 compose) and SVG validation.
import type { ArtDirection, EditMode, Focus, Illustration, Project, RenderRequest, Story } from "../shared/types.js";

export function splitParagraphs(story: Story): string[] {
  return story
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}

/** P1 tool_1 select: (r1 + r2 + r3* + r4) -> (r5 scenePassage + r6 sceneIllustration). */
export function selectScene(project: Project, sceneId: string): { scenePassage: string; sceneIllustration: Illustration | null } {
  const scene = project.storyGraph.nodes.find((n) => n.id === sceneId);
  if (!scene) throw new Error(`Unknown scene ${sceneId}`);
  const paras = splitParagraphs(project.story);
  const [a, b] = scene.paragraphs;
  const scenePassage = paras.slice(Math.min(a, b), Math.max(a, b) + 1).join("\n\n");
  const sceneIllustration = project.illustrations.find((i) => i.id === scene.illustrationId) ?? null;
  return { scenePassage, sceneIllustration };
}

/** P3 tool_2 compose: (r16 + r12 + r10 + r11 + r1 + r17) -> (r18 renderRequest + r11). */
export function composeRenderRequest(args: {
  refinedPrompt: string;
  focus: Focus;
  artDirection: ArtDirection;
  baseSvg: string;
  editMode: EditMode;
  variantCount?: number;
}): RenderRequest {
  const characterLine = args.focus.characters.length
    ? "\nCharacters: " + args.focus.characters.map((c) => `${c.name} (${c.appearance})`).join("; ")
    : "";
  return {
    baseSvg: args.baseSvg,
    prompt: args.refinedPrompt.trim() + characterLine,
    style: [args.artDirection.style, args.artDirection.mood].filter(Boolean).join(", "),
    palette: args.artDirection.palette,
    mode: args.editMode,
    variantCount: Math.max(1, Math.min(4, args.variantCount ?? 3)),
  };
}

/** Validate and sanitise model-produced SVG (no scripts, handlers, or external refs). */
export function sanitizeSvg(svg: string): string {
  let s = svg.trim();
  const start = s.indexOf("<svg");
  const end = s.lastIndexOf("</svg>");
  if (start < 0 || end < 0) throw new Error("Not an SVG document");
  s = s.slice(start, end + 6);
  s = s.replace(/<script[\s\S]*?<\/script>/gi, "");
  s = s.replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "");
  s = s.replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, "");
  s = s.replace(/(href\s*=\s*)("|')(?!#)[^"']*\2/gi, '$1"#"');
  if (!/xmlns=/.test(s.slice(0, 200))) s = s.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"');
  return s;
}

