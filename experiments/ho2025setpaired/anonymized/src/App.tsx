import { useEffect, useState } from 'react';
import { api, type Library } from './api';
import { assignPlan } from './plan';
import type { Book, GenerationSettings, Question, ReadingMode, SessionPlan } from './types';
import { SetupView } from './components/SetupView';
import { QuestionsView } from './components/QuestionsView';
import { PlanView } from './components/PlanView';
import { ReadingView } from './components/ReadingView';
import { ParentReadView } from './components/ParentReadView';

type Tab = 'setup' | 'questions' | 'plan' | 'read';

interface Saved {
  bookId: string | null; // r5
  guidelines: string; // r4
  settings: GenerationSettings; // r6
  selectedTypes: string[]; // r8
  questions: Question[]; // r9 (latest version)
  plan: SessionPlan | null; // r15
}

const KEY = 'story-questions-state-v1';
const load = (): Partial<Saved> => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}');
  } catch {
    return {};
  }
};

export function App() {
  const saved = load();
  const [library, setLibrary] = useState<Library | null>(null);
  const [tab, setTab] = useState<Tab>(saved.questions?.length ? 'questions' : 'setup');
  const [bookId, setBookId] = useState<string | null>(saved.bookId ?? null);
  const [guidelines, setGuidelines] = useState<string>(saved.guidelines ?? '');
  const [settings, setSettings] = useState<GenerationSettings>(saved.settings ?? { childAge: 5, numQuestions: 4, focus: '' });
  const [selectedTypes, setSelectedTypes] = useState<string[]>(saved.selectedTypes ?? []);
  const [questions, setQuestions] = useState<Question[]>(saved.questions ?? []);
  const [plan, setPlan] = useState<SessionPlan | null>(saved.plan ?? null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.library().then((lib) => {
      setLibrary(lib);
      setGuidelines((g) => g || lib.guidelines);
    }).catch((e) => setError(`Could not reach the server: ${e.message}`));
  }, []);

  useEffect(() => {
    const s: Saved = { bookId, guidelines, settings, selectedTypes, questions, plan };
    localStorage.setItem(KEY, JSON.stringify(s));
  }, [bookId, guidelines, settings, selectedTypes, questions, plan]);

  const book: Book | null = library?.books.find((b) => b.id === bookId) ?? null;

  // P1 [human_1 select] r5 — choosing a different book discards questions tied to the old one.
  function selectBook(b: Book) {
    if (b.id !== bookId) {
      setQuestions([]);
      setSelectedTypes([]);
      setPlan(null);
    }
    setBookId(b.id);
  }

  // P1: [tool_1 compose] → [model select] r8* → [model generate]~ r9*
  async function generate() {
    if (!book) return;
    setError(null);
    try {
      setBusy('Choosing question types…');
      const { selectedTypes: types } = await api.selectTypes(book.id, guidelines, settings);
      setSelectedTypes(types);
      setBusy('Writing questions…');
      const { questions: qs } = await api.generateQuestions(book.id, guidelines, settings, types);
      setQuestions(qs);
      setPlan(null);
      setTab('questions');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  // P2 [human_1 modify] r9_1 → r9_2
  const editQuestion = (q: Question) => setQuestions((qs) => qs.map((x) => (x.id === q.id ? q : x)).sort((a, b) => a.page - b.page));

  // P3 [model modify]~ r9_1 → r9_2 (one item)
  async function regenerateQuestion(id: string) {
    if (!book) return;
    const { question } = await api.modifyQuestion(book.id, questions, id, selectedTypes);
    setQuestions((qs) => qs.map((x) => (x.id === id ? question : x)).sort((a, b) => a.page - b.page));
  }

  // P4 r8_1 → r8_2, [model modify]~ r9_1 → r9_2
  async function retype(types: string[]) {
    if (!book) return;
    const { questions: qs } = await api.retype(book.id, questions, types);
    setSelectedTypes(types);
    setQuestions(qs);
  }

  // P5 [human_1 specify] r14 → [tool_1 assign] r15
  const specifyMode = (mode: ReadingMode) => setPlan(assignPlan(mode, questions));

  const tabs: { id: Tab; label: string; enabled: boolean }[] = [
    { id: 'setup', label: '1 · Book & reader', enabled: true },
    { id: 'questions', label: '2 · Questions', enabled: !!book && questions.length > 0 },
    { id: 'plan', label: '3 · Plan', enabled: questions.length > 0 },
    { id: 'read', label: '4 · Read', enabled: !!plan },
  ];

  return (
    <div className="app">
      <header>
        <h1>📖 Story Questions</h1>
        <nav>
          {tabs.map((t) => (
            <button key={t.id} className={`tab ${tab === t.id ? 'active' : ''}`} disabled={!t.enabled} onClick={() => setTab(t.id)}>
              {t.label}
            </button>
          ))}
        </nav>
      </header>
      {error && <div className="error banner">{error} <button className="small" onClick={() => setError(null)}>×</button></div>}
      <main>
        {!library ? (
          <p className="muted">Loading…</p>
        ) : tab === 'setup' ? (
          <SetupView library={library} book={book} onSelectBook={selectBook} guidelines={guidelines} onGuidelines={setGuidelines}
            settings={settings} onSettings={setSettings} onGenerate={generate} busy={busy} />
        ) : tab === 'questions' && book ? (
          <QuestionsView book={book} questionTypes={library.questionTypes} selectedTypes={selectedTypes} questions={questions}
            onEdit={editQuestion} onRegenerate={regenerateQuestion} onRetype={retype} onContinue={() => setTab('plan')} />
        ) : tab === 'plan' && book ? (
          <PlanView book={book} questions={questions} plan={plan} onSpecifyMode={specifyMode} onModifyPlan={setPlan} onStart={() => setTab('read')} />
        ) : tab === 'read' && book && plan ? (
          plan.mode === 'ai_led' ? (
            <ReadingView book={book} questions={questions} plan={plan} onExit={() => setTab('plan')} />
          ) : (
            <ParentReadView book={book} questions={questions} plan={plan} onExit={() => setTab('plan')} />
          )
        ) : null}
      </main>
    </div>
  );
}
