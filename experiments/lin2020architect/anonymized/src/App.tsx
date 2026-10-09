import { useCallback, useEffect, useState } from 'react';
import type { Asset, Layout, Room } from './types';
import { SAMPLE_ASSETS, SAMPLE_LAYOUT } from './sample';
import { renderRoom } from './tools/render';
import Planner from './components/Planner';
import Walkthrough from './components/Walkthrough';
import Composer from './components/Composer';

type Tab = 'planner' | 'walkthrough' | 'compose';
const STORE = 'system-x-room-v1';

interface Saved { layout: Layout; assets: Asset[]; history: { layout: Layout; assets: Asset[] }[] }

function load(): Saved {
  try {
    const s = JSON.parse(localStorage.getItem(STORE) ?? '');
    if (s?.layout?.room && Array.isArray(s.assets)) return { history: [], ...s };
  } catch { /* fall through */ }
  return { layout: SAMPLE_LAYOUT, assets: SAMPLE_ASSETS, history: [] };
}

export default function App() {
  const [tab, setTab] = useState<Tab>('planner');
  const [saved, setSaved] = useState<Saved>(load);
  const [render, setRender] = useState(''); // r1

  // r1 is always rendered from r2 + r3
  useEffect(() => {
    let live = true;
    renderRoom(saved.layout, saved.assets).then((r) => live && setRender(r));
    localStorage.setItem(STORE, JSON.stringify(saved));
    return () => { live = false; };
  }, [saved]);

  const room: Room = { render, layout: saved.layout, assets: saved.assets };

  /** Commit a new r2 + r3 (output of tool_3 modify or loading a composed room). Earlier versions are kept for undo. */
  const commit = useCallback((next: { layout: Layout; assets: Asset[] }) => {
    setSaved((s) => ({ ...next, history: [...s.history, { layout: s.layout, assets: s.assets }].slice(-50) }));
  }, []);
  const undo = useCallback(() => {
    setSaved((s) => s.history.length ? { ...s.history[s.history.length - 1], history: s.history.slice(0, -1) } : s);
  }, []);

  return (
    <div className="app">
      <header>
        <h1>System X <span>room planner</span></h1>
        <nav>
          <button className={tab === 'planner' ? 'on' : ''} onClick={() => setTab('planner')}>Planner</button>
          <button className={tab === 'walkthrough' ? 'on' : ''} onClick={() => setTab('walkthrough')}>Walkthrough</button>
          <button className={tab === 'compose' ? 'on' : ''} onClick={() => setTab('compose')}>Compose</button>
        </nav>
        <div className="spacer" />
        <button onClick={undo} disabled={!saved.history.length} title="Revert the last modification">Undo ({saved.history.length})</button>
        <button onClick={() => commit({ layout: SAMPLE_LAYOUT, assets: SAMPLE_ASSETS })}>Load sample room</button>
      </header>
      <main>
        {tab === 'planner' && <Planner room={room} commit={commit} />}
        {tab === 'walkthrough' && room.render && <Walkthrough room={room} />}
        {tab === 'compose' && <Composer onOpen={(r) => { commit(r); setTab('planner'); }} />}
      </main>
    </div>
  );
}
