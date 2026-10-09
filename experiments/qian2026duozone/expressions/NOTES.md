# NOTES — decisions the design did not determine

The design gives only five expressions: no goal, no system or process descriptions, no
representation descriptions, no references, no images. Everything below is my choice.

## Overall interpretation
- **Domain**: from `zone_templates`, `windows`, `apps`, `workspace`, `occlusion_zones`, `layout_constraints` I read
  it as a window-layout / workspace manager with an AI that sets up a workspace for a goal.
  Implemented as a **simulated 16:9 desktop** in the browser (real OS window control is not possible from a web app).
- **Process mapping**: three modes in one app — ① *Recommend workspace* (P1 + P2 + P3),
  ② *Arrange windows* (P4), ③ *Keep-clear zones* (P5). P3 is merged into P2's review step: the
  suggested windows are directly draggable/resizable before the keep/drop decision; moving one
  makes it `suggested_workspace_2`, and "Reset to suggestion" restores `_1`.
- **Connections**: the confirmed workspace replaces the live windows, which are the `windows_1`
  used in P4/P5. P5 operates on P4's `arrangement_zones` and the live windows.
- **Triggers**: P2's machine chain (model select → … → tool translate) runs automatically after one
  "Recommend workspace" click, since no human step lies in between. P5's evaluate runs live on
  every change to occlusions/zones/windows; its modify runs on "Resolve overlaps". P4's loop is one
  round per window drop and ends when the user leaves the mode.

## Representations (contents invented)
- `spoken_goal`: live microphone input via the browser Web Speech API; not stored as audio.
- `goal`: free text field, also typed manually (fallback when speech is unsupported).
- `zone_templates`: 8 built-in layouts (full, two columns, main+sidebar, three columns, priority grid, quadrants, rows, center focus) as normalized rects.
- Multi-select of templates (`*` on the selection): **several selected templates are composed side by side**, each in an equal-width vertical slice. Changing the selection regenerates the zones (manual zone edits are lost).
- `recommendation_zones` / `arrangement_zones`: normalized rects with ids; user can move, resize (corner handle), remove.
- `interaction_logs`: `{timestamp, appId, action: open|focus|close|move|accept|reject, goal?, durationSec?}`, JSON file on the server, seeded with a synthetic 2-week history; reset button.
- `layout_constraints`: `{maxApps, minZoneWidth, minZoneHeight, pinnedApps, excludedApps, gap}`; editor with number/range inputs and app chips cycling pinned → excluded → neutral.
- App catalog: 16 fictional generic apps with colour, category, preferred shape and minimum size.
- `recommended_apps` + `relevance_scores`: one aligned list `{appId, relevance 0..1, reason}`; shown as bars.
- `cost_matrix`: apps × zones, cost 0..1 (1 = infeasible) = 0.35·size-shortfall + 0.25·shape mismatch + 0.4·prominence mismatch (relevant / frequently used apps → big, central zones). Shown as a heat table.
- `assignment_prompt`: plain text with goal, zone geometry, apps with relevance, the cost matrix and constraints; shown in a collapsible block.
- `app_assignments`: `{appId, zoneId, rationale}[]`.
- `optimized_zones`: assignments validated (unknown ids, duplicate apps/zones — keeps the more relevant app) then empty zones merged into an adjacent assigned zone sharing a full edge, and a gap applied.
- `app_decisions`: Keep / Drop per app (on the window and in the sidebar); "Apply workspace" requires every app decided; "Keep all" shortcut.
- `spatial_edit`: the drop point of a dragged window; the window snaps to the topmost zone under it.
- `occlusion_zones`: user-drawn rectangles labelled "keep clear" (hatched pink), movable/resizable/deletable.
- `overlap_warning` (visual): pulsing red overlay on each intersection + a count banner.
- `avoidOcclusions`: each zone/window is shrunk to the largest of the four sub-rectangles left/right/above/below the occlusion; Undo keeps the previous version.

## Constraint enforcement
- `recommendApps` enforces excluded apps, pinned apps (added with relevance 1), de-duplication, relevance clamped to 0..1, and the count limit min(maxApps, #zones) in code, not only in the prompt. The JSON schema restricts `appId` to the allowed catalog ids.
- `assignApps` restricts `appId`/`zoneId` to valid enums via JSON schema; semantic repair is in `executeAssignments`.
- Cost 1 for zones below the min width/height constraint or the app's minimum.

## Model prompts
- **model select** — system: "You are the app-recommendation component of a workspace layout assistant…"; user prompt: goal, allowed apps, zones with area, usage frequency from logs, past goal→app pairs, limit and pinned apps.
- **model assign** — system: "You are the layout-assignment component…"; user prompt is exactly `assignment_prompt_1`.
- Both use `--json-schema` structured output, `--tools ""`, `--no-session-persistence`, model `sonnet` (env `CLAUDE_MODEL`), 180 s timeout, run in the OS temp directory.

## Generative handling (`~`)
The design marks no step as generative (`~`), but both model steps produce new content; I still show a stepper with spinners, error display, "Regenerate" and human review before the workspace is applied. Stale runs are ignored if the user restarts.

## Stack, layout, styling
- Node 20 + Express (TypeScript via tsx), Vite 5 + React 18 + TypeScript, plain CSS, Vitest. No UI or state library; state in `App.tsx` `useState`.
- Shared deterministic logic in `shared/` (used by client, server and tests). Tool steps (tool_1, tool_3) run in the browser; model steps on the server.
- Layout: dark header with mode tabs; left: screen canvas + dock of app launchers; right: 380 px sidebar with the current mode's controls. Indigo accent, amber dashed recommendation zones, indigo dashed arrangement zones.
- Persistence: only interaction logs (JSON file). Workspace state is in memory.

## Did the design remind me of a published system?
Partly. The combination of zone templates, app recommendation from interaction logs, a cost
matrix plus assignment, and **occlusion zones** strongly suggests a **mixed-reality / AR
workspace layout system** — I recall research on adaptive MR UI layout such as *AUIT* /
*SemanticAdapt* / Lindlbauer et al.'s "Context-Aware Online Adaptation of Mixed Reality
Interfaces" (UIST 2019), which uses an optimization (assignment of apps to slots with a cost
from relevance, utility and occlusion avoidance), and possibly a recent LLM-based follow-up
that has an LLM do the assignment. I cannot name a specific published system that matches all five processes.
Choices influenced by that knowledge rather than the design:
- reading `cost_matrix` as an app × zone utility/placement cost combining size fit, relevance and usage, and `tool_3` as an optimizer;
- interpreting `occlusion_zones` as regions that must remain visible and resolving them by shrinking windows/zones away from them.
Window-zone templates and snap-on-drop were also influenced by desktop tiling tools (e.g. Windows Snap Layouts / FancyZones), not by any paper.
Everything else (2D web simulation instead of MR, catalog, prompts, formulas, UI) is my own choice.
