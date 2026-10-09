/** Process 2 — Generate research threads. Runs every step of the design in order. */
import { EventEmitter } from 'node:events';
import crypto from 'node:crypto';
import type { CitationContext, Clip, ThreadRun } from '../types.js';
import { save, state } from '../store.js';
import { embed } from '../model/embeddings.js';
import { extractSeedReferences } from './seedReferences.js';
import { buildCitationGraph } from './citationGraph.js';
import { beliefPropagation, embedContext } from './rank.js';
import { retrieveDocuments } from './retrieve.js';
import { extractCitationContexts, parsePdf } from './parsePdf.js';
import { clusterHierarchy, filterContexts } from './filterCluster.js';
import { labelThreads } from './label.js';
import { assembleThreads } from './assemble.js';

export const runEvents = new EventEmitter();
runEvents.setMaxListeners(100);

export function startRun(selectedClips: Clip[]): ThreadRun {
  const run: ThreadRun = {
    id: crypto.randomUUID().slice(0, 8),
    createdAt: Date.now(),
    clipIds: selectedClips.map((c) => c.id),
    status: 'running',
    log: [],
  };
  state.runs.unshift(run);
  save();
  generateThreads(run, selectedClips).catch((e) => {
    run.status = 'error';
    run.error = (e as Error).message;
    emit(run, 'error', run.error);
  });
  return run;
}

function emit(run: ThreadRun, stage: string, message: string) {
  run.stage = stage;
  run.log.push({ t: Date.now(), stage, message });
  save();
  runEvents.emit(run.id, run);
}

async function generateThreads(run: ThreadRun, selected_clips: Clip[]) {
  const log = (stage: string) => (m: string) => emit(run, stage, m);

  // [tool_6 extract] -> seed_references
  emit(run, 'seed_references', 'resolving papers cited in the selected clips');
  const { seeds: seed_references, unresolved } = await extractSeedReferences(selected_clips, state.papers);
  run.seedReferences = seed_references;
  if (unresolved.length) emit(run, 'seed_references', `could not resolve ${unresolved.length} cited reference(s)`);
  if (!seed_references.length) throw new Error('None of the references cited in the selected clips could be resolved.');
  emit(run, 'seed_references', `${seed_references.length} seed reference(s)`);

  // [tool_1 execute] -> citation_graph
  emit(run, 'citation_graph', 'retrieving two-hop citation graph');
  const citation_graph = await buildCitationGraph(seed_references, log('citation_graph'));

  // [model_1 translate] -> context_embeddings
  emit(run, 'context_embeddings', 'embedding clip context and graph papers');
  const context_embeddings = await embedContext(
    selected_clips.map((c) => c.text),
    citation_graph,
  );

  // [tool_2 execute] -> ranked_papers
  const ranked_papers = beliefPropagation(citation_graph, context_embeddings);
  run.rankedPapers = ranked_papers.slice(0, 30);
  emit(run, 'ranked_papers', `ranked ${ranked_papers.length} papers`);

  // [tool_3 match] -> source_documents
  emit(run, 'source_documents', 'acquiring open-access full texts of top-ranked papers');
  const source_documents = await retrieveDocuments(ranked_papers, {}, log('source_documents'));
  if (!source_documents.length) throw new Error('No open-access full texts could be retrieved for the top-ranked papers.');

  // [tool_4 extract] -> citation_contexts
  emit(run, 'citation_contexts', `parsing ${source_documents.length} PDFs`);
  const citation_contexts: CitationContext[] = [];
  for (const doc of source_documents) {
    try {
      const parsed = await parsePdf(doc.pdfFile);
      citation_contexts.push(...extractCitationContexts(doc.work, parsed));
    } catch (e) {
      emit(run, 'citation_contexts', `could not parse "${doc.work.title.slice(0, 50)}"`);
    }
  }
  emit(run, 'citation_contexts', `${citation_contexts.length} citing sentences`);
  if (!citation_contexts.length) throw new Error('No citing sentences found in the retrieved papers.');

  // [model_2 translate] -> citation_embeddings
  emit(run, 'citation_embeddings', 'embedding citing sentences');
  const citation_embeddings = await embed(
    'model_2',
    citation_contexts.map((c) => c.text),
  );
  const clipEmbeddings = await embed(
    'model_2',
    selected_clips.map((c) => c.text),
  );

  // [tool_5 select] -> relevant_contexts + relevant_embeddings
  const { relevant: relevant_contexts, relevantEmbeddings: relevant_embeddings } = filterContexts(
    citation_contexts,
    citation_embeddings,
    clipEmbeddings,
  );
  emit(run, 'relevant_contexts', `kept ${relevant_contexts.length} relevant citing sentences`);

  // [tool_5 compose] -> thread_hierarchy_1
  const thread_hierarchy_1 = clusterHierarchy(relevant_contexts, relevant_embeddings);
  emit(run, 'thread_hierarchy', `clustered into ${thread_hierarchy_1.children.length} top-level threads`);

  // [model_3 generate]~ -> thread_labels
  const contexts = Object.fromEntries(relevant_contexts.map((c) => [c.id, c]));
  emit(run, 'thread_labels', 'summarizing clusters into thread labels');
  const thread_labels = await labelThreads(thread_hierarchy_1, contexts, log('thread_labels'));

  // [tool_5 compose] -> thread_hierarchy_2
  const embById = new Map(relevant_contexts.map((c, i) => [c.id, relevant_embeddings[i]]));
  run.hierarchy = assembleThreads(thread_hierarchy_1, thread_labels, embById);
  run.contexts = contexts;
  run.status = 'done';
  emit(run, 'done', 'research threads ready');
}
