import { useState } from 'react';
import { useApp, currentScript, currentChartData } from './store.ts';
import { ScriptPanel } from './panels/ScriptPanel.tsx';
import { IllustrationPanel } from './panels/IllustrationPanel.tsx';
import { ChartPanel } from './panels/ChartPanel.tsx';
import { AnimationPanel } from './panels/AnimationPanel.tsx';
import { VideoPanel } from './panels/VideoPanel.tsx';

const TABS = [
  { id: 'script', label: '1 · Script', sub: 'P1–P2' },
  { id: 'illustrations', label: '2 · Illustrations', sub: 'P3–P4' },
  { id: 'chart', label: '3 · Chart', sub: 'P5–P8' },
  { id: 'animation', label: '4 · Animation', sub: 'P9–P10' },
  { id: 'video', label: '5 · Video', sub: 'P11–P13' },
] as const;

export function App() {
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('script');
  const s = useApp();
  const done: Record<string, boolean> = {
    script: !!currentScript(s),
    illustrations: s.illustrations.some((i) => i.svg),
    chart: !!currentChartData(s) && s.spec_check?.verdict === 'valid',
    animation: s.bound_animations.length > 0,
    video: s.data_video.length > 0,
  };
  return (
    <div className="app">
      <header>
        <div className="brand">System X <span>financial data-video studio</span></div>
        <nav>
          {TABS.map((t) => (
            <button key={t.id} className={`tab ${tab === t.id ? 'active' : ''} ${done[t.id] ? 'done' : ''}`} onClick={() => setTab(t.id)}>
              {t.label} <small>{t.sub}</small>
            </button>
          ))}
        </nav>
      </header>
      <main>
        {tab === 'script' && <ScriptPanel />}
        {tab === 'illustrations' && <IllustrationPanel />}
        {tab === 'chart' && <ChartPanel />}
        {tab === 'animation' && <AnimationPanel />}
        {tab === 'video' && <VideoPanel />}
      </main>
    </div>
  );
}
