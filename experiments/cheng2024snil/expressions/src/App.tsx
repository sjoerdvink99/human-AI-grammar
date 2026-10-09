import { useEffect, useState } from 'react';
import type { EventDetail, GameData, GameFlowPoint, GameSummary, News, PipelineMessage, StoryContext, TraceStep } from '../shared/types.ts';
import { api } from './api.ts';
import { GamePicker, InsightForm, PipelineTrace } from './components/Panels.tsx';
import { NewsPlayer } from './components/NewsPlayer.tsx';
import { GameFlow } from './components/GameFlow.tsx';
import { ChartEditor, DescriptionEditor, EpisodeList } from './components/Editors.tsx';

const PROCESS_2 = ['human specify', 'model_1 extract', 'tool_2 decompose', 'model_2 assign', 'tool_4 extract', 'tool_3 extract', 'tool_4 match',
  'tool_4 select', 'tool_4 compose', 'model_3 generate', 'tool_5 extract', 'tool_5 execute', 'tool_5 translate', 'model_3 generate', 'tool_5 compose'];
const PROCESS_5 = ['human modify', 'tool_5 extract', 'tool_5 execute', 'tool_5 translate', 'model_3 generate', 'tool_5 compose'];

type Tab = 'order' | 'descriptions' | 'charts' | 'versions';

export function App() {
  const [games, setGames] = useState<GameSummary[]>([]);
  const [gameId, setGameId] = useState<string | null>(null);
  const [game, setGame] = useState<GameData | null>(null);
  const [versions, setVersions] = useState<News[]>([]); // every news version is kept (news_1, reordered_news_1, …)
  const [current, setCurrent] = useState(-1);
  const [context, setContext] = useState<StoryContext | null>(null);
  const [trace, setTrace] = useState<TraceStep[]>([]);
  const [expected, setExpected] = useState<string[]>(PROCESS_2);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('order');
  const [flow, setFlow] = useState<GameFlowPoint[]>([]);
  const [selectedEvent, setSelectedEvent] = useState<number | null>(null); // event_selection_1
  const [detail, setDetail] = useState<EventDetail | null>(null); // event_detail_1
  const [focusEpisode, setFocusEpisode] = useState<number | null>(null);

  const news = versions[current] ?? null;

  useEffect(() => { api.games().then(setGames).catch((e) => setError(String(e))); }, []);

  // Process 1: picking a game runs tool_1 execute.
  const pickGame = async (id: string) => {
    setGameId(id); setGame(null); setVersions([]); setCurrent(-1); setTrace([]); setDetail(null); setSelectedEvent(null); setContext(null);
    try {
      setGame(await api.game(id));
      setFlow(await api.gameflow(id)); // process 3: tool_5 translate events_1 -> gameflow_1 (shown once news exists)
    } catch (e) { setError(String(e)); }
  };

  const pushVersion = (n: News) => {
    setVersions((v) => { const next = [...v, n]; setCurrent(next.length - 1); return next; });
  };

  const handleStream = (m: PipelineMessage, onDone: (n: News, c?: StoryContext) => void) => {
    if (m.type === 'step') setTrace((t) => [...t, m.trace]);
    else if (m.type === 'done') onDone(m.news, m.context);
    else setError(m.message);
  };

  // Process 2
  const generate = async (insight: string) => {
    if (!gameId) return;
    setBusy(true); setError(null); setTrace([]); setExpected(PROCESS_2); setDetail(null); setSelectedEvent(null);
    try {
      await api.story(gameId, insight, (m) => handleStream(m, (n, c) => { setVersions([n]); setCurrent(0); if (c) setContext(c); }));
    } catch (e) { setError(String(e)); }
    setBusy(false);
  };

  // Process 3
  const selectEvent = async (eventId: number) => {
    if (!gameId) return;
    setSelectedEvent(eventId);
    try { setDetail(await api.eventDetail(gameId, eventId, news)); } catch (e) { setError(String(e)); }
  };

  // Process 4
  const reorder = async (order: string[]) => {
    if (!news) return;
    setBusy(true); setError(null);
    try { pushVersion(await api.reorder(news, order)); } catch (e) { setError(String(e)); }
    setBusy(false);
  };

  // Process 5
  const revise = async (edits: Record<string, string>) => {
    if (!news) return;
    setBusy(true); setError(null); setTrace([]); setExpected(PROCESS_5);
    try { await api.revise(news, edits, (m) => handleStream(m, (n) => pushVersion(n))); } catch (e) { setError(String(e)); }
    setBusy(false);
  };

  // Process 6
  const customize = async (edits: Parameters<typeof api.customize>[1]) => {
    if (!news) return;
    setBusy(true); setError(null);
    try { pushVersion(await api.customize(news, edits)); } catch (e) { setError(String(e)); }
    setBusy(false);
  };

  return (
    <div className="app">
      <header>
        <h1>Game Story Studio</h1>
        <span className="muted">insight → data video news</span>
        {news && <span className="version-pill">{news.version}</span>}
      </header>
      {error && <div className="error" onClick={() => setError(null)}>{error} <span className="muted">(click to dismiss)</span></div>}
      <main>
        <aside className="left">
          <GamePicker games={games} gameId={gameId} game={game} onPick={pickGame} />
          <InsightForm game={game} busy={busy} onSubmit={generate} />
          {(trace.length > 0 || busy) && <PipelineTrace trace={trace} running={busy} expected={expected} />}
        </aside>

        <section className="center">
          {!news && <div className="placeholder">{game ? (busy ? 'Building the story… each step appears in the pipeline panel.' : 'Write an insight to generate a data video story.') : 'Pick a game to start.'}</div>}
          {news && game && (
            <>
              <div className="news-head">
                <h2>{news.headline}</h2>
                <div className="muted">“{news.insight}” · topic <b>{news.topic}</b> · task <b>{news.task}</b></div>
              </div>
              <NewsPlayer news={news} game={game} focusEpisode={focusEpisode} />
              <section className="card">
                <h3>Game flow</h3>
                <GameFlow points={flow} game={game} news={news} selectedId={selectedEvent} onSelect={selectEvent} detail={detail}
                  onJumpToEpisode={(i) => { setFocusEpisode(null); setTimeout(() => setFocusEpisode(i)); }} />
              </section>
            </>
          )}
        </section>

        <aside className="right">
          {news && (
            <section className="card">
              <div className="tabs">
                {(['order', 'descriptions', 'charts', 'versions'] as Tab[]).map((t) => (
                  <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>{t[0].toUpperCase() + t.slice(1)}</button>
                ))}
              </div>
              {tab === 'order' && <EpisodeList news={news} busy={busy} onApply={reorder} />}
              {tab === 'descriptions' && <DescriptionEditor news={news} busy={busy} onApply={revise} />}
              {tab === 'charts' && <ChartEditor news={news} stats={context?.selected_stats ?? []} busy={busy} onApply={customize} />}
              {tab === 'versions' && (
                <ul className="versions">
                  {versions.map((v, i) => (
                    <li key={i} className={i === current ? 'active' : ''}>
                      <button className="link" onClick={() => setCurrent(i)}><b>{v.version}</b> <span className="muted small">{new Date(v.createdAt).toLocaleTimeString()}</span></button>
                      <ol className="small">{v.episodes.map((e) => <li key={e.id}>{e.title} <span className="muted">({e.chart.kind})</span></li>)}</ol>
                    </li>
                  ))}
                  <li className="muted small">Edits always build on the version you are viewing.</li>
                </ul>
              )}
            </section>
          )}
        </aside>
      </main>
    </div>
  );
}
