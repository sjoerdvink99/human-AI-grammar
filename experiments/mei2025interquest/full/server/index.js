// System X server — wires processes 1–5 of design.json together.
import express from 'express';
import path from 'node:path';
import { Store, selectAdoptable, newId } from './tools/store.js';
import { scoreCandidates, selectTarget } from './tools/uncertainty.js';
import { visitPages, extractItemInformation, composeResultsTable } from './tools/browser.js';
import { createJob, getJob, step, skip, run } from './jobs.js';
import { ONBOARDING_SURVEY, toInitialPreferences, generateInitialKnowledge } from './processes/p1_initialize.js';
import { translateQuery, selectRelevantKnowledge, inferInterests } from './processes/p2_search.js';
import { matchRelatedTasks, taskText } from './processes/match.js';
import { selectQuestionCandidates, chooseStrategy, generateClarificationQuestion, generateExploratoryQuestion, refineKnowledge, expandKnowledge } from './processes/p34_questions.js';
import { adjustKnowledge, proposeKnowledge, scoreProposals } from './processes/p5_update.js';

export const store = new Store();
const searches = new Map(); // searchId → per-search state (search_task_1, inferred_interests_1, results_table_1, question …)

const app = express();
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.resolve('public')));

app.get('/api/state', (_req, res) => {
  res.json({
    onboarded: !!store.data.onboarding,
    survey: ONBOARDING_SURVEY,
    userKnowledge: store.userKnowledge,
    knowledgeVersion: store.knowledgeVersion,
    taskHistories: store.taskHistories.map((t) => ({ id: t.id, source: t.source, query: t.query, createdAt: t.createdAt, feedback: t.feedback })),
  });
});

app.get('/api/knowledge/versions', (_req, res) => res.json(store.data.knowledgeVersions.map(({ items, ...v }) => ({ ...v, count: items.length, items }))));
app.get('/api/jobs/:id', (req, res) => { const j = getJob(req.params.id); j ? res.json(j) : res.status(404).json({ error: 'no such job' }); });
app.post('/api/reset', (_req, res) => { store.reset(); searches.clear(); res.json({ ok: true }); });

// ---------------- Process 1: Initialize User Knowledge ----------------
app.post('/api/onboarding', (req, res) => {
  const goals = (req.body.goals || []).filter((g) => ONBOARDING_SURVEY.goals.includes(g));
  // [human select] onboarding_survey_1 → initial_preferences_1*
  const initialPreferences = toInitialPreferences(req.body.answers || {});
  if (!initialPreferences.length) return res.status(400).json({ error: 'Answer at least one item question.' });
  const job = createJob('initialize', [['tool_3 compose', 'task_histories_1*'], ['model_1 generate~', 'user_knowledge_1*']]);
  run(job, async () => {
    const histories = await step(job, 0, async () => store.composeSeedHistories(initialPreferences, goals).filter((t) => t.source === 'onboarding'));
    const knowledge = await step(job, 1, () => generateInitialKnowledge(histories, goals));
    return { userKnowledge: store.commitKnowledge(knowledge, 'initialized from onboarding') };
  });
  res.json({ jobId: job.id });
});

// ---------------- Process 2: Personalized Conversational Search ----------------
app.post('/api/search', (req, res) => {
  const query = String(req.body.query || '').trim();
  if (!query) return res.status(400).json({ error: 'Enter a search query.' });
  const searchId = newId('search');
  const s = { id: searchId, query, previousSearchId: req.body.previousSearchId || null };
  searches.set(searchId, s);
  const job = createJob('search', [
    ['model_1 translate', 'search_task_1'],
    ['model_2 match', 'related_tasks_1*'],
    ['model_1 select', 'relevant_knowledge_1*'],
    ['model_1 generate~', 'inferred_interests_1*'],
    ['tool_1 execute', 'web_pages_1*'],
    ['tool_1 extract', 'item_information_1*'],
    ['tool_1 compose', 'results_table_1'],
  ]);
  job.data.searchId = searchId;
  run(job, async () => {
    const histories = store.taskHistories;
    const knowledge = store.userKnowledge; // user_knowledge_1 as of the start of this search
    s.searchTask = await step(job, 0, () => translateQuery(query));
    job.data.searchTask = s.searchTask;
    // Processes 3/4 start "during a search", as soon as search_task_1 exists.
    job.data.questionJobId = startQuestionProcess(s, knowledge).id;

    const queryText = `${s.searchTask.itemType} — ${query} — goal: ${s.searchTask.goal}`;
    s.relatedTasks = await step(job, 1, () => matchRelatedTasks(queryText, histories));
    job.data.relatedTasks = s.relatedTasks.map((r) => ({ ...r, text: taskText(histories.find((t) => t.id === r.taskId) || {}) }));
    s.relevantKnowledge = await step(job, 2, () => selectRelevantKnowledge(s.searchTask, knowledge));
    job.data.relevantKnowledge = s.relevantKnowledge;
    s.inferredInterests = await step(job, 3, () => inferInterests(s.searchTask, s.relatedTasks, s.relevantKnowledge, histories, knowledge));
    job.data.inferredInterests = s.inferredInterests;

    const session = await step(job, 4, (progress) => visitPages(s.searchTask, progress));
    try {
      s.webPages = session.webPages;
      job.data.webPages = s.webPages;
      if (!s.webPages.length) throw new Error('No web pages could be loaded for this search.');
      const items = await step(job, 5, () => extractItemInformation(session, s.inferredInterests));
      s.resultsTable = await step(job, 6, async () => composeResultsTable(items, s.inferredInterests));
      job.data.resultsTable = s.resultsTable;
    } finally {
      await session.close();
    }
    return { searchId };
  });
  res.json({ jobId: job.id, searchId });
});

// ---------------- Processes 3 & 4: question selection (shared prefix) ----------------
function startQuestionProcess(s, knowledge) {
  const job = createJob('question', [
    ['model_1 select', 'question_candidates_1*'],
    ['tool_2 evaluate', 'entropy_scores_1*'],
    ['tool_2 select', 'question_target_1'],
    ['model_1 evaluate~', 'question_strategy_1'],
    ['model_1 generate~', 'clarification_question_1 / exploratory_question_1'],
  ]);
  s.questionJobId = job.id;
  return run(job, async () => {
    const candidates = await step(job, 0, () => selectQuestionCandidates(s.searchTask, knowledge));
    job.data.candidates = candidates.map((c) => ({ ...c, knowledge: knowledge.find((k) => k.id === c.knowledgeId) }));
    if (candidates.length >= 2) {
      // Process 3 — Uncertainty-Driven Knowledge Clarification
      job.data.process = 3;
      const scores = await step(job, 1, async () => scoreCandidates(candidates, knowledge));
      job.data.entropyScores = scores;
      const target = await step(job, 2, async () => selectTarget(candidates, scores));
      const item = knowledge.find((k) => k.id === target.knowledgeId);
      job.data.target = { ...target, knowledge: item };
      const strategy = await step(job, 3, () => chooseStrategy(target, item, s.searchTask));
      job.data.strategy = strategy;
      const question = await step(job, 4, () => generateClarificationQuestion(item, strategy, s.searchTask));
      s.question = { process: 3, target, item, strategy, question };
    } else {
      // Process 4 — Cold-Start Preference Exploration
      job.data.process = 4;
      skip(job, 1, 'fewer than two applicable candidates → exploratory question');
      skip(job, 2, 'cold start');
      skip(job, 3, 'cold start');
      const question = await step(job, 4, () => generateExploratoryQuestion(s.searchTask, candidates, knowledge));
      s.question = { process: 4, question };
    }
    job.data.question = s.question.question;
    return { process: s.question.process };
  });
}

// [human specify] → clarification_answer_1 / exploratory_answer_1, then [model_1 modify]~ or [model_1 expand]~
app.post('/api/search/:id/answer', (req, res) => {
  const s = searches.get(req.params.id);
  if (!s?.question) return res.status(404).json({ error: 'No open question for this search.' });
  const selected = String(req.body.selected || '').trim();
  if (!s.question.question.options.includes(selected)) return res.status(400).json({ error: 'Choose one of the options.' });
  const answer = { selected, details: String(req.body.details || '').trim() };
  const q = s.question;
  s.question = null; // one answer per question
  const job = createJob('answer', [[q.process === 3 ? 'model_1 modify~' : 'model_1 expand~', 'user_knowledge_2*']]);
  run(job, () => store.withKnowledgeLock(async () => {
    const current = store.userKnowledge;
    const next = await step(job, 0, () => (q.process === 3
      ? refineKnowledge(current, current.find((k) => k.id === q.item.id) || q.item, q.question, answer, q.strategy, s.searchTask)
      : expandKnowledge(current, q.question, answer, s.searchTask)));
    return { userKnowledge: store.commitKnowledge(next, q.process === 3 ? `clarified: ${q.item.content}` : 'expanded by exploratory question') };
  }));
  res.json({ jobId: job.id });
});

// ---------------- Process 5: Update User Knowledge from Task History ----------------
app.post('/api/search/:id/feedback', (req, res) => {
  const s = searches.get(req.params.id);
  if (!s?.resultsTable) return res.status(404).json({ error: 'No finished search with this id.' });
  if (s.feedbackGiven) return res.status(409).json({ error: 'Feedback already submitted for this search.' });
  const valid = new Set(s.inferredInterests);
  // [human evaluate] results_table_1 → search_feedback_1
  const feedback = {
    wanted: (req.body.wanted || []).filter((x) => valid.has(x)),
    unwanted: (req.body.unwanted || []).filter((x) => valid.has(x)),
    notes: String(req.body.notes || '').trim(),
  };
  if (!feedback.wanted.length && !feedback.unwanted.length && !feedback.notes) return res.status(400).json({ error: 'Mark at least one column or write a note.' });
  s.feedbackGiven = true;
  const job = createJob('update', [
    ['tool_3 compose', 'task_histories_2*'],
    ['model_2 match', 'related_tasks_2*'],
    ['model_1 modify~', 'user_knowledge_3*'],
    ['model_1 generate~', 'knowledge_proposals_1*'],
    ['model_1 evaluate~', 'proposal_confidences_1*'],
    ['tool_3 select', 'adopted_knowledge_1*'],
    ['tool_3 compose', 'user_knowledge_4*'],
  ]);
  run(job, async () => {
    const task = await step(job, 0, async () => store.addTaskHistory({ query: s.query, searchTask: s.searchTask, inferredInterests: s.inferredInterests, results: s.resultsTable, feedback }));
    const related = await step(job, 1, () => matchRelatedTasks(taskText(task), store.taskHistories, task.id));
    job.data.relatedTasks = related.map((r) => ({ ...r, text: taskText(store.taskHistories.find((t) => t.id === r.taskId) || {}) }));
    return store.withKnowledgeLock(async () => {
      const adjusted = await step(job, 2, () => adjustKnowledge(store.userKnowledge, task));
      store.commitKnowledge(adjusted.userKnowledge, 'adjusted from search feedback');
      job.data.changes = adjusted.changes;
      const proposals = await step(job, 3, () => proposeKnowledge(store.userKnowledge, related, store.taskHistories, task));
      const confidences = await step(job, 4, () => scoreProposals(proposals, store.taskHistories));
      const { evaluated, adopted } = await step(job, 5, async () => selectAdoptable(proposals, confidences, [task.id, ...related.map((r) => r.taskId)], store.userKnowledge));
      job.data.proposals = evaluated;
      const final = await step(job, 6, async () => (adopted.length ? store.adoptKnowledge(adopted) : store.userKnowledge));
      return { userKnowledge: final };
    });
  });
  res.json({ jobId: job.id });
});

const PORT = Number(process.env.PORT || 3000);
app.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
