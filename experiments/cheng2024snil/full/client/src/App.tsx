import { useEffect, useState } from 'react';
import type { GameData, GameListing, StoryState } from '../../shared/types.ts';
import { api, type Job } from './api.ts';
import GamePicker from './components/GamePicker.tsx';
import InsightForm from './components/InsightForm.tsx';
import PipelineProgress from './components/PipelineProgress.tsx';
import Gameflow from './components/Gameflow.tsx';
import StorylineEditor from './components/StorylineEditor.tsx';
import NewsView from './components/NewsView.tsx';
import EpisodeEditor from './components/EpisodeEditor.tsx';
import AnalysisPanel from './components/AnalysisPanel.tsx';

export default function App() {
  const [games, setGames] = useState<GameListing[]>([]);
  const [gameId, setGameId] = useState<string>('');
  const [game, setGame] = useState<GameData | null>(null);
  const [gameError, setGameError] = useState('');
  const [loadingGame, setLoadingGame] = useState(false);
  const [story, setStory] = useState<StoryState | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [selectedEpisode, setSelectedEpisode] = useState<string | null>(null);
  const [savedStories, setSavedStories] = useState<Awaited<ReturnType<typeof api.stories>>>([]);
  const [hoverEpisode, setHoverEpisode] = useState<string | null>(null);

  useEffect(() => {
    api.games().then((g) => { setGames(g); if (g[0]) setGameId(g[0].gameId); });
    api.stories().then(setSavedStories).catch(() => {});
  }, []);

  // Process 1 — Collect game data, triggered by selecting a game
  useEffect(() => {
    if (!gameId) return;
    setLoadingGame(true); setGameError(''); setGame(null);
    api.game(gameId).then(setGame).catch((e) => setGameError(e.message)).finally(() => setLoadingGame(false));
  }, [gameId]);

  // Process 2 — poll the generation job
  useEffect(() => {
    if (!job || job.status !== 'running') return;
    const t = setInterval(async () => {
      const j = await api.job(job.id);
      setJob(j);
      if (j.status === 'done' && j.storyId) {
        const s = await api.story(j.storyId);
        setStory(s); setSelectedEpisode(s.news.order[0] ?? null);
        api.stories().then(setSavedStories).catch(() => {});
      }
    }, 800);
    return () => clearInterval(t);
  }, [job]);

  const generate = async (insight: string) => {
    setStory(null); setSelectedEpisode(null);
    try { setJob(await api.generate(gameId, insight)); }
    catch (e) { setJob({ id: '', status: 'error', steps: [], error: (e as Error).message }); }
  };

  const openStory = async (id: string) => {
    const s = await api.story(id);
    setGameId(s.news.gameId); setStory(s); setJob(null); setSelectedEpisode(s.news.order[0] ?? null);
  };

  const storyGame = story && game && game.metadata.gameId === story.news.gameId ? game : null;
  const generating = job?.status === 'running';

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand"><span className="ball">●</span> System X <span className="sub">episode-based basketball news</span></div>
        {story && <div className="version">news v{story.news.version} · {story.news.lastChange}</div>}
      </header>
      <div className="layout">
        <aside className="left">
          <GamePicker games={games} gameId={gameId} onChange={(id) => { setGameId(id); setStory(null); setJob(null); }} game={game} loading={loadingGame} error={gameError} disabled={generating} />
          {game && <InsightForm game={game} onSubmit={generate} busy={generating} />}
          {job && <PipelineProgress job={job} />}
          {story && <AnalysisPanel story={story} />}
          {savedStories.length > 0 && (
            <section className="panel">
              <h3>Saved stories</h3>
              <ul className="saved">
                {savedStories.slice(0, 8).map((s) => (
                  <li key={s.storyId}><button className="link" onClick={() => openStory(s.storyId)} title={s.insight}>{s.headline}</button><div className="muted small">“{s.insight.slice(0, 60)}{s.insight.length > 60 ? '…' : ''}”</div></li>
                ))}
              </ul>
            </section>
          )}
        </aside>

        <main className="center">
          {!story && !generating && (
            <div className="empty">
              <h2>Pick a game, then type an insight.</h2>
              <p>The system finds supporting evidence, builds an episode outline and writes a news story with charts and highlight clips. You can then reorder episodes, rewrite their descriptions and change their charts.</p>
            </div>
          )}
          {generating && <div className="empty"><div className="spinner" /> <h2>Writing your story…</h2><p className="muted">Progress is shown on the left.</p></div>}
          {story && storyGame && (
            <>
              <Gameflow events={storyGame.events} meta={storyGame.metadata} news={story.news} highlightEpisode={hoverEpisode ?? selectedEpisode} onPickEpisode={setSelectedEpisode} />
              <StorylineEditor story={story} onChange={setStory} selected={selectedEpisode} onSelect={setSelectedEpisode} onHover={setHoverEpisode} />
              <NewsView news={story.news} meta={storyGame.metadata} selected={selectedEpisode} onSelect={setSelectedEpisode} />
            </>
          )}
        </main>

        <aside className="right">
          {story && selectedEpisode && story.news.episodes[selectedEpisode] ? (
            <EpisodeEditor key={`${selectedEpisode}-${story.news.episodes[selectedEpisode].version}`} story={story} episodeId={selectedEpisode} onChange={setStory} />
          ) : (
            <section className="panel muted">Select an episode to edit its description and chart.</section>
          )}
        </aside>
      </div>
    </div>
  );
}
