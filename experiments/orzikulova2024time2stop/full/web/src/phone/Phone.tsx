import { AVAILABLE_APPS, appById } from '../../../shared/apps.ts';
import type { Intervention, PublicState } from '../../../shared/types.ts';
import type { LabelPrompt, OpenApp } from '../App.tsx';
import { GuardApp } from './GuardApp.tsx';
import { InterventionOverlay } from './InterventionOverlay.tsx';
import { LabelPromptOverlay } from './LabelPromptOverlay.tsx';

interface Props {
  server: PublicState;
  simNow: number;
  batteryLevel: number;
  onWifi: boolean;
  openApp: OpenApp | null;
  guardOpen: boolean;
  checking: boolean;
  labelPrompt: LabelPrompt | null;
  intervention: Intervention | null;
  onLaunch: (appId: string) => void;
  onHome: () => void;
  onOpenGuard: () => void;
  onAnswerPrompt: (overuse: boolean | null) => void;
  onFinishIntervention: (feedback: 'agree' | 'disagree' | null, response: 'leave' | 'continue') => void;
  onStateChange: (s: PublicState) => void;
  refresh: () => void;
}

export function Phone(p: Props) {
  const time = new Date(p.simNow);
  const app = p.openApp ? appById(p.openApp.appId) : null;
  return (
    <div className="phone">
      <div className="phone-screen">
        <div className="statusbar">
          <span>{time.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
          <span className="statusbar-mid">{p.checking ? 'checking…' : ''}</span>
          <span>{p.onWifi ? 'Wi-Fi' : '4G'} · {Math.round(p.batteryLevel)}%</span>
        </div>

        <div className="phone-body">
          {!p.openApp && !p.guardOpen && (
            <div className="home">
              <div className="home-date">{time.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}</div>
              <div className="app-grid">
                {AVAILABLE_APPS.map((a) => (
                  <button key={a.id} className="app-icon" onClick={() => p.onLaunch(a.id)}>
                    <span className="glyph" style={{ background: a.color, color: a.id === 'calendar' || a.id === 'kakaotalk' ? '#222' : '#fff' }}>{a.glyph}</span>
                    <span className="app-name">{a.name}{p.server.monitoredApps.includes(a.id) ? ' •' : ''}</span>
                  </button>
                ))}
                <button className="app-icon" onClick={p.onOpenGuard}>
                  <span className="glyph guard-glyph">◐</span>
                  <span className="app-name">Overuse Guard</span>
                </button>
              </div>
            </div>
          )}

          {p.guardOpen && <GuardApp server={p.server} onStateChange={p.onStateChange} refresh={p.refresh} />}

          {p.openApp && app && (
            <div className="app-screen">
              <div className="app-header" style={{ background: app.color, color: app.id === 'calendar' || app.id === 'kakaotalk' ? '#222' : '#fff' }}>
                {app.name}
              </div>
              <div className="app-feed">
                <div className="session-chip">In this session: {Math.floor((p.simNow - p.openApp.startedAt) / 60_000)} min</div>
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="feed-card"><div className="feed-thumb" /><div className="feed-lines"><div /><div /></div></div>
                ))}
              </div>
            </div>
          )}

          {p.labelPrompt && <LabelPromptOverlay prompt={p.labelPrompt} onAnswer={p.onAnswerPrompt} />}
          {p.intervention && <InterventionOverlay intervention={p.intervention} onFinish={p.onFinishIntervention} />}
        </div>

        <div className="navbar">
          <button onClick={p.onHome} title="Home">○ Home</button>
        </div>
      </div>
    </div>
  );
}
