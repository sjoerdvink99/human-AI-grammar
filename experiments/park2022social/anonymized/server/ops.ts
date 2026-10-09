// [model …] operations from design.json. Each takes typed representations, composes its prompt
// with the matching [tool compose] function, calls the model, and enforces the output shape.
import {
  composeAltIdeaPrompts,
  composeBuildOnPrompt,
  composeDetailPrompts,
  composeExpandBriefPrompt,
  composeExpandPrompt,
  composeIdeaPrompts,
  composeVariantsPrompt,
} from '../shared/compose.ts';
import {
  NestedListSchema,
  StringListSchema,
  VariantsSchema,
  type Brief,
  type ChildrenResponse,
  type DetailsResponse,
  type ExpandBriefResponse,
  type ExpandSpec,
  type IdeasResponse,
  type NodeSelection,
  type TreeNode,
  type VariantSpec,
  type VariantsResponse,
} from '../shared/types.ts';
import { callModel } from './model.ts';

const dedupe = (xs: string[]) => [...new Map(xs.map((x) => [x.toLowerCase(), x])).values()];

/** Process 1: [model expand]~ r1 → r2* (exactly brief.branches items). */
export async function expandBrief(brief: Brief): Promise<ExpandBriefResponse> {
  const prompt = composeExpandBriefPrompt(brief);
  const out = await callModel(prompt, StringListSchema);
  const branches = dedupe(out.items).slice(0, brief.branches);
  if (branches.length < 2) throw new Error('Model returned too few branches');
  return { prompt, branches };
}

/** Process 1: [model generate]~ r3 → r4 for one branch. Process 4 uses alt=true (r23 → r24). */
export async function generateIdeas(brief: Brief, branches: string[], index: number, alt = false): Promise<IdeasResponse> {
  const prompt = alt ? composeAltIdeaPrompts(brief, branches)[index] : composeIdeaPrompts(brief, branches)[index];
  if (!prompt) throw new Error('Branch index out of range');
  const out = await callModel(prompt, StringListSchema);
  return { prompt, ideas: dedupe(out.items).slice(0, brief.ideasPerBranch) };
}

/** Processes 1 and 4: [model generate]~ r5 → r6 / r25 → r26 for one branch. */
export async function generateDetails(brief: Brief, branch: string, ideas: string[]): Promise<DetailsResponse> {
  const prompt = composeDetailPrompts(brief, [branch], [ideas])[0];
  const out = await callModel(prompt, NestedListSchema);
  return {
    prompt,
    details: out.groups.map((g) => ({ idea: g.parent, items: g.items.slice(0, brief.detailsPerIdea) })),
  };
}

/** Process 2: [model generate]~ r12 → r13*. */
export async function generateChildren(brief: Brief, tree: TreeNode, sel: NodeSelection, spec: ExpandSpec): Promise<ChildrenResponse> {
  const prompt = composeExpandPrompt(brief, tree, sel, spec);
  const out = await callModel(prompt, StringListSchema);
  return { prompt, children: dedupe(out.items).slice(0, spec.count) };
}

/** Process 3: [model generate]~ r18 → r19*. */
export async function buildOnUserIdea(brief: Brief, tree: TreeNode, sel: NodeSelection, userIdea: string): Promise<ChildrenResponse> {
  const prompt = composeBuildOnPrompt(brief, tree, sel, userIdea);
  const out = await callModel(prompt, StringListSchema);
  return { prompt, children: dedupe(out.items).slice(0, 3) };
}

/** Process 5: [model generate]~ r31 → r26_2*. */
export async function generateVariants(brief: Brief, tree: TreeNode, sel: NodeSelection, spec: VariantSpec): Promise<VariantsResponse> {
  const prompt = composeVariantsPrompt(brief, tree, sel, spec);
  const out = await callModel(prompt, VariantsSchema);
  return {
    prompt,
    variants: out.variants
      .slice(0, spec.variants)
      .map((v) => ({ label: v.label, items: v.items.slice(0, spec.childrenPerVariant) })),
  };
}
