// Model steps (model_1 language model, model_3 image model). One prompt per operation, built only from
// the representations in the state that precedes the step in design.json.
import { z } from "zod";
import { callModel } from "./model.ts";
import {
  FRAMEWORK_INFO,
  RATIONALE_STRATEGIES,
  type Framework,
  type LockedFields,
  type Paper,
  type PaperGroup,
  type PaperTopics,
  type Perspective,
  type RationaleStrategy,
} from "../shared/types.ts";
import { sanitizeSvg } from "./tools/svg.ts";

const uid = (prefix: string) => `${prefix}_${Math.random().toString(36).slice(2, 9)}`;

const paperList = (papers: { id: string; title: string; venue?: string; year?: number | null }[]) =>
  papers.map((p) => `- [${p.id}] ${p.title}${p.venue ? ` (${p.venue}${p.year ? `, ${p.year}` : ""})` : ""}`).join("\n");

const frameworkText = (f: Framework) => {
  const info = FRAMEWORK_INFO[f];
  return `${info.label} framework: ${info.blurb} Use ${info.minClusters}–${info.maxClusters} thematic clusters.`;
};

const SYSTEM_M1 =
  "You help researchers organize their publications into coherent research narratives for talks, job talks and statements. " +
  "You write concise, specific academic English. Never invent papers. Output JSON only.";

// ───────────────────────── process 1: model_1 assign ─────────────────────────
const TopicsOut = z.object({
  categories: z.array(z.object({ name: z.string().min(1), paperIds: z.array(z.string()) })).min(1),
});

export async function assignPaperTopics(papers: Paper[], intent: string): Promise<PaperTopics> {
  const out = await callModel({
    role: "model_1",
    system: SYSTEM_M1,
    prompt:
      `Researcher's focus and narrative intent:\n${intent || "(not given)"}\n\n` +
      `Group these publications into 3–8 topic categories with short, specific names (2–5 words). ` +
      `Every paper id must appear in exactly one category.\n\nPapers:\n${paperList(papers)}`,
    jsonSchema: {
      type: "object",
      properties: {
        categories: {
          type: "array",
          items: {
            type: "object",
            properties: { name: { type: "string" }, paperIds: { type: "array", items: { type: "string" } } },
            required: ["name", "paperIds"],
          },
        },
      },
      required: ["categories"],
    },
    schema: TopicsOut,
  });
  // Enforce: every paper gets exactly one existing category.
  const valid = new Set(papers.map((p) => p.id));
  const categories = out.categories.map((c, i) => ({ id: `t${i + 1}`, name: c.name.trim() }));
  const assignments: Record<string, string> = {};
  out.categories.forEach((c, i) => {
    for (const id of c.paperIds) if (valid.has(id) && !assignments[id]) assignments[id] = categories[i].id;
  });
  const missing = papers.filter((p) => !assignments[p.id]);
  if (missing.length) {
    categories.push({ id: "t_other", name: "Other" });
    for (const p of missing) assignments[p.id] = "t_other";
  }
  return { categories, assignments };
}

// ─────────────────── shared normalization of perspectives ───────────────────
const ClusterOut = z.object({ theme: z.string().min(1), description: z.string(), paperIds: z.array(z.string()) });
const PerspectiveOut = z.object({ contribution: z.string().min(1), clusters: z.array(ClusterOut).min(1) });
const perspectiveJsonSchema = {
  type: "object",
  properties: {
    contribution: { type: "string" },
    clusters: {
      type: "array",
      items: {
        type: "object",
        properties: {
          theme: { type: "string" },
          description: { type: "string" },
          paperIds: { type: "array", items: { type: "string" } },
        },
        required: ["theme", "description", "paperIds"],
      },
    },
  },
  required: ["contribution", "clusters"],
};

/** Drop unknown ids, keep each paper in at most one cluster, drop empty clusters. */
function normalizeClusters(clusters: z.infer<typeof ClusterOut>[], valid: Set<string>) {
  const seen = new Set<string>();
  return clusters
    .map((c) => ({
      id: uid("c"),
      theme: c.theme.trim(),
      description: c.description.trim(),
      paperIds: c.paperIds.filter((id) => valid.has(id) && !seen.has(id) && (seen.add(id), true)),
    }))
    .filter((c) => c.paperIds.length > 0);
}

// ───────────────────── process 2: model_1 generate~ ─────────────────────
export async function generateCandidatePerspectives(
  selected: Paper[],
  intent: string,
  framework: Framework,
  n = 8,
): Promise<Perspective[]> {
  const out = await callModel({
    role: "model_1",
    system: SYSTEM_M1,
    prompt:
      `Researcher's focus and narrative intent:\n${intent || "(not given)"}\n\n` +
      `${frameworkText(framework)}\n\n` +
      `Propose ${n} clearly different candidate research narratives ("perspectives") over the papers below. Each has:\n` +
      `- contribution: one or two sentences stating the overarching research contribution, first person plural ("My research…").\n` +
      `- clusters: thematic clusters in the order the framework implies, each with a short theme (2–6 words), a one-sentence description of how it serves the contribution, and the ids of the papers assigned to it.\n` +
      `Assign every paper to exactly one cluster. Vary the angle between candidates (by method, problem, user group, impact…).\n\n` +
      `Papers:\n${paperList(selected)}`,
    jsonSchema: {
      type: "object",
      properties: { candidates: { type: "array", items: perspectiveJsonSchema } },
      required: ["candidates"],
    },
    schema: z.object({ candidates: z.array(PerspectiveOut).min(1) }),
    timeoutMs: 300_000,
  });
  const valid = new Set(selected.map((p) => p.id));
  const paperTitles = Object.fromEntries(selected.map((p) => [p.id, p.title]));
  const { minClusters, maxClusters } = FRAMEWORK_INFO[framework];
  const all = out.candidates
    .map((c) => ({
      id: uid("persp"),
      source: "topdown" as const,
      framework,
      contribution: c.contribution.trim(),
      clusters: normalizeClusters(c.clusters, valid),
      paperTitles,
    }))
    .filter((p) => p.clusters.length > 0);
  // Enforce the framework's cluster count where possible.
  const fitting = all.filter((p) => p.clusters.length >= minClusters && p.clusters.length <= maxClusters);
  return fitting.length >= 4 ? fitting : all;
}

// ───────────────── process 3 / 5: model_1 modify~ (regenerate unlocked) ─────────────────
export async function regenerateUnlocked(perspective: Perspective, locked: LockedFields): Promise<Perspective> {
  const isLocked = (cid: string) => locked.clusters[cid] ?? { theme: false, papers: false };
  const view = {
    framework: perspective.framework,
    contribution: { text: perspective.contribution, locked: locked.contribution },
    clusters: perspective.clusters.map((c) => ({
      id: c.id,
      theme: c.theme,
      description: c.description,
      themeLocked: isLocked(c.id).theme,
      paperIds: c.paperIds,
      papersLocked: isLocked(c.id).papers,
    })),
    papers: perspective.paperTitles,
  };
  const out = await callModel({
    role: "model_1",
    system: SYSTEM_M1,
    prompt:
      `${frameworkText(perspective.framework)}\n\nHere is a research narrative the researcher has edited. ` +
      `Components marked locked must be kept exactly as they are. Rewrite only the unlocked components so the whole ` +
      `narrative is coherent with the locked parts:\n` +
      `- if the contribution is unlocked, write a new contribution statement;\n` +
      `- for clusters whose theme is unlocked, write a new theme and description;\n` +
      `- papers in clusters whose papers are unlocked may be reassigned among the clusters whose papers are unlocked.\n` +
      `Keep the same cluster ids and their order. Every paper must stay in exactly one cluster.\n\n` +
      JSON.stringify(view, null, 2) +
      `\n\nReturn {"contribution": string, "clusters": [{"id", "theme", "description", "paperIds"}]}.`,
    jsonSchema: {
      type: "object",
      properties: {
        contribution: { type: "string" },
        clusters: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              theme: { type: "string" },
              description: { type: "string" },
              paperIds: { type: "array", items: { type: "string" } },
            },
            required: ["id", "theme", "description", "paperIds"],
          },
        },
      },
      required: ["contribution", "clusters"],
    },
    schema: z.object({
      contribution: z.string().min(1),
      clusters: z.array(ClusterOut.extend({ id: z.string() })),
    }),
  });
  return applyLocks(perspective, locked, out);
}

/** Enforce locked_fields in code: locked parts are copied from the input, whatever the model returned. */
export function applyLocks(
  before: Perspective,
  locked: LockedFields,
  out: { contribution: string; clusters: { id: string; theme: string; description: string; paperIds: string[] }[] },
): Perspective {
  const byId = new Map(out.clusters.map((c) => [c.id, c]));
  const lockedPaperIds = new Set(
    before.clusters.filter((c) => locked.clusters[c.id]?.papers).flatMap((c) => c.paperIds),
  );
  const movable = new Set(before.clusters.filter((c) => !locked.clusters[c.id]?.papers).flatMap((c) => c.paperIds));
  const placed = new Set<string>();
  const clusters = before.clusters.map((c) => {
    const l = locked.clusters[c.id] ?? { theme: false, papers: false };
    const gen = byId.get(c.id);
    const theme = l.theme || !gen?.theme.trim() ? c.theme : gen.theme.trim();
    const description = l.theme || !gen ? c.description : gen.description.trim();
    let paperIds: string[];
    if (l.papers || !gen) paperIds = l.papers ? [...c.paperIds] : [];
    else paperIds = gen.paperIds.filter((id) => movable.has(id) && !lockedPaperIds.has(id) && !placed.has(id));
    paperIds.forEach((id) => placed.add(id));
    return { ...c, theme, description, paperIds };
  });
  // Papers the model dropped go back to their original cluster.
  for (const c of before.clusters)
    for (const id of c.paperIds)
      if (!placed.has(id)) {
        clusters.find((x) => x.id === c.id)!.paperIds.push(id);
        placed.add(id);
      }
  return {
    ...before,
    contribution: locked.contribution || !out.contribution.trim() ? before.contribution : out.contribution.trim(),
    clusters,
  };
}

// ───────────────────── process 4: model_1 generate~ (bottom-up) ─────────────────────
export async function generateBottomUpPerspective(
  selected: Paper[],
  intent: string,
  framework: Framework,
  grouping: PaperGroup[],
): Promise<Perspective> {
  const titles = Object.fromEntries(selected.map((p) => [p.id, p.title]));
  const groups = grouping.filter((g) => g.paperIds.length > 0);
  if (groups.length === 0) throw new Error("Put at least one paper into a group first.");
  const out = await callModel({
    role: "model_1",
    system: SYSTEM_M1,
    prompt:
      `Researcher's focus and narrative intent:\n${intent || "(not given)"}\n\n${frameworkText(framework)}\n\n` +
      `The researcher grouped their papers themselves (groups are listed in the order of the framework). ` +
      `Do NOT move papers. For each group write a short theme label (2–6 words) and a one-sentence description of how it ` +
      `serves the overall contribution, taking the researcher's working label into account if given. ` +
      `Then write the overarching contribution statement (one or two sentences, "My research…") that ties the groups together in the framework's structure.\n\n` +
      groups
        .map(
          (g, i) =>
            `Group ${i + 1} (id ${g.id})${g.label ? ` — working label: "${g.label}"` : ""}:\n` +
            g.paperIds.map((id) => `  - ${titles[id] ?? id}`).join("\n"),
        )
        .join("\n\n") +
      `\n\nReturn {"contribution", "groups": [{"id", "theme", "description"}]} with one entry per group.`,
    jsonSchema: {
      type: "object",
      properties: {
        contribution: { type: "string" },
        groups: {
          type: "array",
          items: {
            type: "object",
            properties: { id: { type: "string" }, theme: { type: "string" }, description: { type: "string" } },
            required: ["id", "theme", "description"],
          },
        },
      },
      required: ["contribution", "groups"],
    },
    schema: z.object({
      contribution: z.string().min(1),
      groups: z.array(z.object({ id: z.string(), theme: z.string(), description: z.string() })),
    }),
  });
  const gen = new Map(out.groups.map((g) => [g.id, g]));
  return {
    id: uid("persp"),
    source: "bottomup",
    framework,
    contribution: out.contribution.trim(),
    // The user's grouping is authoritative: paper assignments are copied, never generated.
    clusters: groups.map((g, i) => {
      const s = gen.get(g.id) ?? out.groups[i];
      return {
        id: g.id,
        theme: s?.theme?.trim() || g.label || `Theme ${i + 1}`,
        description: s?.description?.trim() ?? "",
        paperIds: [...g.paperIds],
      };
    }),
    paperTitles: Object.fromEntries(groups.flatMap((g) => g.paperIds).map((id) => [id, titles[id] ?? id])),
  };
}

// ───────────────────── process 6 / 7: model_3 generate~ ─────────────────────
export async function generateIllustration(perspective: Perspective): Promise<string> {
  const out = await callModel({
    role: "model_3",
    system:
      "You are an image generation model that outputs images as standalone SVG documents. You make clean, flat, " +
      "abstract editorial illustrations for academic slides: no text, no words, no letters, soft harmonious palette.",
    prompt:
      `Create an illustration that visually evokes this research narrative (${perspective.framework} structure):\n` +
      `Contribution: ${perspective.contribution}\n` +
      `Themes: ${perspective.clusters.map((c) => c.theme).join("; ")}\n\n` +
      `Requirements: a single <svg> element with xmlns="http://www.w3.org/2000/svg" and viewBox="0 0 400 300"; ` +
      `only basic shapes, paths, gradients; no <text>, no scripts, no external images; under 6000 characters. ` +
      `Return {"svg": "<svg …>…</svg>"}.`,
    jsonSchema: { type: "object", properties: { svg: { type: "string" } }, required: ["svg"] },
    schema: z.object({ svg: z.string().transform((s, ctx) => {
      try {
        return sanitizeSvg(s);
      } catch (e) {
        ctx.addIssue({ code: "custom", message: (e as Error).message });
        return z.NEVER;
      }
    }) }),
  });
  return out.svg;
}

// ───────────────────── process 8: model_1 generate~ (rationale) ─────────────────────
export async function generateRationale(perspective: Perspective, strategy: RationaleStrategy): Promise<{ title: string; narration: string }> {
  return callModel({
    role: "model_1",
    system: SYSTEM_M1,
    prompt:
      `Research narrative (${perspective.framework} structure):\nContribution: ${perspective.contribution}\n` +
      perspective.clusters.map((c, i) => `Theme ${i + 1}: ${c.theme} — ${c.description}`).join("\n") +
      `\n\nWrite a spoken narration (90–150 words) for a talk that explains WHY this research contribution matters, ` +
      `using this rhetorical strategy: ${RATIONALE_STRATEGIES[strategy]}.\n` +
      `Do not fabricate quotations, statistics or citations: if the strategy needs one, write a placeholder in square brackets ` +
      `like [quote from an expert on X] for the researcher to fill in. Also give a short slide title (max 8 words).`,
    jsonSchema: {
      type: "object",
      properties: { title: { type: "string" }, narration: { type: "string" } },
      required: ["title", "narration"],
    },
    schema: z.object({ title: z.string().min(1), narration: z.string().min(20) }),
  });
}
