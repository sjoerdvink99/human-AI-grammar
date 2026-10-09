// [tool compose] steps that build instruction-language prompts (r3, r5, r12, r18, r23, r25, r31).
// Each function only reads the representations present in the state before its step.
import type { Brief, ExpandSpec, NodeSelection, TreeNode, VariantSpec } from './types.ts';

const JSON_RULE =
  'Respond with a single JSON object and nothing else — no prose, no markdown fences.';

function briefBlock(brief: Brief): string {
  return [`Topic: ${brief.topic}`, brief.context.trim() ? `Context: ${brief.context.trim()}` : '']
    .filter(Boolean)
    .join('\n');
}

/** Outline rendering of a tree for use inside prompts. */
export function treeToOutline(node: TreeNode, depth = 0): string {
  const line = `${'  '.repeat(depth)}- ${node.text}`;
  return [line, ...node.children.map((c) => treeToOutline(c, depth + 1))].join('\n');
}

/** Prompt for [model expand]: r1 → r2*. */
export function composeExpandBriefPrompt(brief: Brief): string {
  return `You help someone explore a topic as an idea map.
${briefBlock(brief)}

Expand the topic into exactly ${brief.branches} distinct, non-overlapping branches (main aspects or directions to explore).
Each branch is a short title of 2–6 words.
${JSON_RULE}
Format: {"items": ["branch 1", "branch 2", ...]}`;
}

/** r3* — one prompt per branch asking for ideas (r1 + r2* → r3*). */
export function composeIdeaPrompts(brief: Brief, branches: string[]): string[] {
  return branches.map(
    (branch) => `You help someone explore a topic as an idea map.
${briefBlock(brief)}
All branches of the map: ${branches.map((b) => `"${b}"`).join(', ')}

For the branch "${branch}", generate exactly ${brief.ideasPerBranch} concrete, specific ideas that belong to this branch and not to the others.
Each idea is one sentence of at most 15 words.
${JSON_RULE}
Format: {"items": ["idea 1", ...]}`,
  );
}

/** r5* — one prompt per branch asking for details of each of its ideas (r1 + r2* + r4* → r5*). */
export function composeDetailPrompts(brief: Brief, branches: string[], ideas: string[][]): string[] {
  return branches.map(
    (branch, i) => `You help someone explore a topic as an idea map.
${briefBlock(brief)}
Branch: "${branch}"
Ideas in this branch:
${(ideas[i] ?? []).map((idea) => `- ${idea}`).join('\n')}

For every idea above, give exactly ${brief.detailsPerIdea} supporting details: a concrete step, example, or consideration.
Each detail is at most 15 words. Keep the ideas' wording unchanged in "parent".
${JSON_RULE}
Format: {"groups": [{"parent": "<idea text>", "items": ["detail", ...]}, ...]}`,
  );
}

const DIRECTION_TEXT: Record<ExpandSpec['direction'], string> = {
  deeper: 'sub-ideas that go one level deeper into it',
  examples: 'concrete real-world examples of it',
  questions: 'open questions worth investigating about it',
  risks: 'risks, objections, or failure modes of it',
};

/** r12 — prompt to expand a selected node (r1 + r9 + r10 + r11 → r12). */
export function composeExpandPrompt(brief: Brief, tree: TreeNode, sel: NodeSelection, spec: ExpandSpec): string {
  return `You help someone explore a topic as an idea map.
${briefBlock(brief)}
The branch being explored:
${treeToOutline(tree)}

Selected node: "${sel.text}" (path: ${sel.path.join(' > ')})
Generate exactly ${spec.count} ${DIRECTION_TEXT[spec.direction]}.
${spec.guidance.trim() ? `Additional guidance from the user: ${spec.guidance.trim()}\n` : ''}Do not repeat anything already in the branch. Each item is at most 15 words.
${JSON_RULE}
Format: {"items": ["...", ...]}`;
}

/** r18 — prompt to build on the user's own idea (r1 + r14 + r16 + r17 → r18). */
export function composeBuildOnPrompt(brief: Brief, tree: TreeNode, sel: NodeSelection, userIdea: string): string {
  return `You help someone explore a topic as an idea map.
${briefBlock(brief)}
The branch being explored:
${treeToOutline(tree)}

The user added their own idea under "${sel.text}":
"${userIdea.trim()}"

Build on the user's idea: give 3 elaborations that make it more concrete or extend it, staying faithful to what they wrote.
Each elaboration is at most 15 words.
${JSON_RULE}
Format: {"items": ["...", ...]}`;
}

/** r23* — prompts for alternative ideas on the tool-selected branches (r1 + r22* → r23*). */
export function composeAltIdeaPrompts(brief: Brief, branches: string[]): string[] {
  return branches.map(
    (branch) => `You help someone explore a topic as an idea map.
${briefBlock(brief)}

Give an alternative take on the branch "${branch}": generate exactly ${brief.ideasPerBranch} ideas from an unexpected or unconventional angle that a first brainstorm would likely miss.
Each idea is one sentence of at most 15 words.
${JSON_RULE}
Format: {"items": ["idea 1", ...]}`,
  );
}

const ANGLE_TEXT: Record<VariantSpec['angle'], string> = {
  mixed: 'each variant should take a clearly different angle from the others',
  practical: 'variants should be practical and immediately actionable, each in a different way',
  bold: 'variants should be ambitious and bold, each in a different way',
  contrarian: 'variants should challenge assumptions or argue the opposite, each in a different way',
};

/** r31 — prompt for alternative child sets of a node (r1 + r9 + r10 + r30 → r31). */
export function composeVariantsPrompt(brief: Brief, tree: TreeNode, sel: NodeSelection, spec: VariantSpec): string {
  return `You help someone explore a topic as an idea map.
${briefBlock(brief)}
The branch being explored:
${treeToOutline(tree)}

Selected node: "${sel.text}" (path: ${sel.path.join(' > ')})
Propose exactly ${spec.variants} alternative ways to develop this node. Each variant is a set of exactly ${spec.childrenPerVariant} child items plus a 1–3 word label naming its angle; ${ANGLE_TEXT[spec.angle]}.
${spec.guidance.trim() ? `Additional guidance from the user: ${spec.guidance.trim()}\n` : ''}Each item is at most 15 words.
${JSON_RULE}
Format: {"variants": [{"label": "...", "items": ["...", ...]}, ...]}`;
}
