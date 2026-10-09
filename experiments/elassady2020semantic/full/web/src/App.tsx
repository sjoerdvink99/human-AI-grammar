import { useCallback, useEffect, useRef, useState } from 'react';
import type { DocumentDetail, EditRequest, GuideStep, TopicDocument, WorkspaceView } from '../../shared/types';
import { api, type Progress } from './api';
import ConceptView from './components/ConceptView';
import GuidedTour from './components/GuidedTour';
import InitWizard from './components/InitWizard';
import Toolbar from './components/Toolbar';
import TopicView from './components/TopicView';

export default function App() {
  const [view, setView] = useState<WorkspaceView | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [initOpen, setInitOpen] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);
  // process 2
  const [selectedTopic, setSelectedTopic] = useState<string | null>(null);
  const [topicDocs, setTopicDocs] = useState<TopicDocument[]>([]);
  const [selectedDoc, setSelectedDoc] = useState<DocumentDetail | null>(null);
  // process 3
  const [selectedWords, setSelectedWords] = useState<string[]>([]);
  // process 4
  const [guide, setGuide] = useState<GuideStep | null>(null);
  const [guideBusy, setGuideBusy] = useState(false);
  const pollRef = useRef<number | null>(null);

  useEffect(() => {
    api
      .workspace()
      .then((v) => {
        setView(v);
        setInitOpen(!v);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoaded(true));
  }, []);

  /** Run a long server call while polling its progress stage. */
  const withProgress = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    setError(null);
    setProgress({ busy: true, stage: 'starting', error: null });
    pollRef.current = window.setInterval(() => api.progress().then((p) => p.busy && setProgress(p)).catch(() => {}), 600);
    try {
      return await fn();
    } catch (e) {
      setError((e as Error).message);
      return undefined;
    } finally {
      if (pollRef.current) window.clearInterval(pollRef.current);
      setProgress(null);
    }
  }, []);

  const quick = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    setError(null);
    try {
      return await fn();
    } catch (e) {
      setError((e as Error).message);
      return undefined;
    }
  }, []);

  // topic selection invalidated when the topic model changes
  useEffect(() => {
    setSelectedTopic(null);
    setTopicDocs([]);
    setSelectedDoc(null);
  }, [view?.topicVersion]);

  const selectTopic = async (id: string | null) => {
    setSelectedTopic(id);
    setSelectedDoc(null);
    if (!id) return setTopicDocs([]);
    const docs = await quick(() => api.topicDocuments(id));
    setTopicDocs(docs ?? []);
  };

  const selectDocument = async (id: string | null) => {
    if (!id) return setSelectedDoc(null);
    const d = await quick(() => api.document(id));
    setSelectedDoc(d ?? null);
  };

  const applyEdit = async (e: EditRequest) => {
    const v = await quick(() => api.edit(e));
    if (v) {
      setView(v);
      setSelectedWords([]);
      if (guide) refreshGuide();
    }
  };

  /** start = new tour (clears skipped suggestions); refresh = re-evaluate within the running tour */
  const startGuide = async () => {
    const g = await quick(() => api.guideStart());
    if (g) setGuide(g);
  };
  const refreshGuide = async () => {
    const g = await quick(() => api.guideNext());
    if (g) setGuide(g);
  };

  const respondGuide = async (decision: 'accept' | 'skip') => {
    if (!guide?.recommendation) return;
    setGuideBusy(true);
    const r = await quick(() => api.guideRespond(guide.recommendation!.id, decision));
    setGuideBusy(false);
    if (r) {
      setView(r.view);
      setGuide(r.next);
    } else refreshGuide();
  };

  if (!loaded) return <div className="splash">Loading…</div>;

  const topicKeywords = selectedTopic ? view?.topicHierarchy.find((t) => t.id === selectedTopic)?.keywords ?? [] : [];

  return (
    <div className="app">
      <Toolbar
        view={view}
        busy={!!progress}
        touring={!!guide}
        onNewCorpus={() => setInitOpen(true)}
        onUpdateProjection={async () => {
          const v = await quick(() => api.updateProjection());
          if (v) setView(v);
        }}
        onUpdateTopics={async () => {
          const v = await withProgress(() => api.updateTopics());
          if (v) setView(v);
        }}
        onToggleTour={async () => {
          if (guide) setGuide(null);
          else startGuide();
        }}
      />
      {error && (
        <div className="error-banner" role="alert">
          {error}
          <button className="link" onClick={() => setError(null)}>
            dismiss
          </button>
        </div>
      )}
      {view && (
        <main className="workspace">
          <section className="panel concept-panel">
            <ConceptView
              view={view}
              selectedWords={selectedWords}
              onSelectWords={setSelectedWords}
              onEdit={applyEdit}
              highlightWords={selectedDoc ? selectedDoc.keywords.map((k) => k.word) : []}
              topicWords={topicKeywords}
              targetRegion={guide?.targetRegion ?? null}
              recommendationWords={guide?.recommendation?.edit.words ?? []}
            />
            {guide && (
              <GuidedTour
                step={guide}
                busy={guideBusy}
                hierarchy={view.conceptHierarchy}
                onAccept={() => respondGuide('accept')}
                onSkip={() => respondGuide('skip')}
                onStop={() => setGuide(null)}
              />
            )}
          </section>
          <section className="panel topic-panel">
            <TopicView
              view={view}
              selectedTopic={selectedTopic}
              topicDocs={topicDocs}
              selectedDoc={selectedDoc}
              onSelectTopic={selectTopic}
              onSelectDocument={selectDocument}
            />
          </section>
        </main>
      )}
      {(initOpen || !view) && (
        <InitWizard
          canClose={!!view}
          onClose={() => setInitOpen(false)}
          withProgress={withProgress}
          onBuilt={(v) => {
            setView(v);
            setInitOpen(false);
            setGuide(null);
            setSelectedWords([]);
          }}
        />
      )}
      {progress && (
        <div className="progress-overlay">
          <div className="progress-card">
            <div className="spinner" />
            <div>
              <strong>Working…</strong>
              <div className="muted">{progress.stage}</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
