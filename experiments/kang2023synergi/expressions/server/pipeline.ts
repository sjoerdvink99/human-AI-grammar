// Process 2: selected_clips_1 -> ... -> thread_hierarchy_2, run as a background job with a step log.
import type { CitationContext, Clip, JobStatus, ThreadResult } from "../shared/types.ts";
import { embedCitationContexts, embedGraphContext, generateThreadLabels } from "./models.ts";
import { extractSeedReferences } from "./tools/tool6_library.ts";
import { buildCitationGraph } from "./tools/tool1_graph.ts";
import { rankPapers } from "./tools/tool2_rank.ts";
import { matchSourceDocuments } from "./tools/tool3_match.ts";
import { extractCitationContexts } from "./tools/tool4_contexts.ts";
import { applyLabels, composeHierarchy, selectRelevant } from "./tools/tool5_threads.ts";

export const jobs = new Map<string, JobStatus>();

export function startThreadsJob(selectedClips: Clip[]): JobStatus {
  const job: JobStatus = { id: Math.random().toString(36).slice(2, 10), state: "running", log: [] };
  jobs.set(job.id, job);
  const log = (step: string, msg: string) => {
    const last = job.log[job.log.length - 1];
    if (last && last.step === step && msg.startsWith("…")) last.msg = msg.slice(1);
    else job.log.push({ t: Date.now(), step, msg });
  };
  runThreads(selectedClips, log)
    .then((r) => {
      job.result = r;
      job.state = "done";
    })
    .catch((e) => {
      job.state = "error";
      job.error = String(e?.message ?? e);
      log("error", job.error);
    });
  return job;
}

export async function runThreads(clips: Clip[], log: (step: string, msg: string) => void): Promise<ThreadResult> {
  log("tool_6 extract", `Resolving references cited in ${clips.length} clip(s)…`);
  const { seeds, raw } = await extractSeedReferences(clips);
  if (!seeds.length) throw new Error("None of the selected clips' references could be resolved in OpenAlex.");
  log("tool_6 extract", `…${seeds.length} seed reference(s): ${seeds.map((s) => s.title).join(" · ").slice(0, 300)}`);

  log("tool_1 execute", "Building citation graph…");
  const graph = await buildCitationGraph(raw);
  log("tool_1 execute", `…Citation graph: ${graph.nodes.length} papers, ${graph.edges.length} citation links`);

  log("model_1 translate", "Embedding clips and graph papers…");
  const { clipVecs, nodeVecs } = await embedGraphContext(clips, graph, (d, t) => log("model_1 translate", `…Embedded ${d}/${t}`));

  log("tool_2 execute", "Ranking papers (personalized PageRank)…");
  const ranked = rankPapers(graph, nodeVecs, clipVecs);
  log("tool_2 execute", `…Top ranked: ${ranked.slice(0, 3).map((r) => r.work.title).join(" · ").slice(0, 300)}`);

  log("tool_3 match", "Matching ranked papers to full texts on arXiv…");
  const docs = await matchSourceDocuments(ranked, (t) => log("tool_3 match", `Full text: ${t}`));
  if (!docs.length) throw new Error("No ranked paper has an accessible full text on arXiv.");

  log("tool_4 extract", "Extracting citation contexts…");
  const contexts = extractCitationContexts(docs);
  log("tool_4 extract", `…${contexts.length} citation contexts from ${docs.length} papers`);
  if (!contexts.length) throw new Error("No citation contexts found in the source documents.");

  log("model_2 translate", "Embedding citation contexts…");
  const ctxVecs = await embedCitationContexts(contexts, (d, t) => log("model_2 translate", `…Embedded ${d}/${t}`));

  log("tool_5 select", "Selecting contexts relevant to your clips…");
  const { relevantContexts, relevantEmbeddings } = selectRelevant(contexts, ctxVecs, clipVecs);
  log("tool_5 select", `…${relevantContexts.length} relevant contexts`);

  log("tool_5 compose", "Clustering into a thread hierarchy…");
  const hierarchy1 = composeHierarchy(relevantContexts, relevantEmbeddings);
  const ctxMap: Record<string, CitationContext> = Object.fromEntries(relevantContexts.map((c) => [c.id, c]));

  log("model_3 generate", "Naming threads…");
  const labels = await generateThreadLabels(hierarchy1, ctxMap);
  const hierarchy2 = applyLabels(hierarchy1, labels);
  log("tool_5 compose", "Thread hierarchy ready.");

  return {
    seedReferences: seeds,
    graphStats: { nodes: graph.nodes.length, edges: graph.edges.length },
    rankedPapers: ranked,
    sourceDocuments: docs.map((d) => ({ id: d.id, title: d.title, arxivId: d.arxivId })),
    contexts: ctxMap,
    hierarchy: hierarchy2,
    clipIds: clips.map((c) => c.id),
    createdAt: Date.now(),
  };
}
