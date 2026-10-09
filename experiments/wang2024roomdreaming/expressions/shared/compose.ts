import type { Controls, Design, ImagePrompt, Selection } from "./types.ts";

/**
 * [tool compose]: requirements + controls + preferred_prompts + new_directions → image_prompts.
 * Deterministic template; one image prompt per direction.
 */
export function composeImagePrompts(
  requirements: string,
  controls: Controls,
  preferredPrompts: string[],
  newDirections: string[],
  idPrefix: string,
): ImagePrompt[] {
  const req = requirements.trim().replace(/\s+/g, " ");
  return newDirections.map((direction, i) => {
    const parts = [
      `${controls.style} ${controls.roomType.toLowerCase()} redesign: ${direction.trim()}`,
      `Palette: ${controls.palette || "designer's choice"}.`,
      `Mood: ${controls.mood || "designer's choice"}.`,
      `Budget: ${controls.budget.toLowerCase()}.`,
    ];
    if (req) parts.push(`Must satisfy: ${req}`);
    if (preferredPrompts.length > 0) {
      parts.push(`Keep what the user liked in earlier designs (${preferredPrompts.length} liked).`);
    }
    parts.push(
      controls.structureFidelity >= 0.66
        ? "Keep walls, windows, doors and floor exactly where they are."
        : controls.structureFidelity >= 0.33
          ? "Keep the room's architecture; furniture layout may change."
          : "Loosely follow the room's architecture.",
    );
    return { id: `${idPrefix}-p${i + 1}`, direction: direction.trim(), text: parts.join(" ") };
  });
}

/**
 * [tool expand]: liked_bookmarked + designs → preferred_prompts.
 * The set of image prompts of every design the user liked or bookmarked, in design order.
 */
export function expandPreferredPrompts(designs: Design[], selection: Selection): string[] {
  const out: string[] = [];
  for (const d of designs) {
    const s = selection[d.id];
    if (s && (s.liked || s.bookmarked) && !out.includes(d.prompt.text)) out.push(d.prompt.text);
  }
  return out;
}
