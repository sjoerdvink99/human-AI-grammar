import { useCallback, useEffect, useRef, useState } from 'react';
import type { CheckResult, Intervention, PublicState } from '../../shared/types.ts';
import { api } from './api.ts';
import { senseContext, type LocationMode } from './sensing.ts';
import { Phone } from './phone/Phone.tsx';
import { SidePanel } from './SidePanel.tsx';

const CHECK_INTERVAL_SIM_MS = 5 * 60_000; // every five minutes of monitored use
const TICK_MS = 250;

export interface OpenApp {
  appId: string;
  sessionId: string;
  startedAt: number;
  lastCheckAt: number;
}

export type LabelPrompt = Extract<CheckResult, { kind: 'label_prompt' }>;

export function App() {
  const [server, setServer] = useState<PublicState | null>(null);
  const [simNow, setSimNow] = useState<number>(0);
  const [speed, setSpeed] = useState(30);
  const [locationMode, setLocationMode] = useState<LocationMode>('auto');
  const [batteryLevel, setBatteryLevel] = useState(82);
  const [onWifi, setOnWifi] = useState(true);
  const [openApp, setOpenApp] = useState<OpenApp | null>(null);
  const [guardOpen, setGuardOpen] = useState(false);
  const [labelPrompt, setLabelPrompt] = useState<LabelPrompt | null>(null);
  const [intervention, setIntervention] = useState<Intervention | null>(null);
  const [checking, setChecking] = useState(false);
  const [lastCheck, setLastCheck] = useState<CheckResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const simRef = useRef(0);
  simRef.current = simNow;
  const openRef = useRef<OpenApp | null>(null);
  openRef.current = openApp;
  const checkingRef = useRef(false);
  const overlayRef = useRef(false);
  overlayRef.current = !!labelPrompt || !!intervention;

  const refresh = useCallback(async () => {
    try {
      const s = await api.state();
      setServer(s);
      setSimNow((t) => (t === 0 ? s.simNow : t));
    } catch (e) {
      setError(String(e));
    }
  }, []);

  useEffect(() => {
    refresh();
    const id = setInterval(refresh, 2000);
    return () => clearInterval(id);
  }, [refresh]);

  // Simulated clock.
  useEffect(() => {
    if (!server) return;
    const id = setInterval(() => {
      setSimNow((t) => t + TICK_MS * speed);
      setBatteryLevel((b) => Math.max(1, b - (TICK_MS * speed) / 60_000 / (openRef.current ? 8 : 60)));
    }, TICK_MS);
    return () => clearInterval(id);
  }, [server !== null, speed]);

  // Report the clock to the server (nightly retrain trigger).
  useEffect(() => {
    const id = setInterval(() => { if (simRef.current) api.clock(simRef.current).catch(() => {}); }, 2000);
    return () => clearInterval(id);
  }, []);

  const runCheck = useCallback(async (app: OpenApp, trigger: 'launch' | 'periodic') => {
    if (checkingRef.current) return;
    checkingRef.current = true;
    setChecking(true);
    try {
      const ctx = senseContext({ simNow: simRef.current, locationMode, batteryLevel, onWifi }, app.appId, app.sessionId, trigger);
      const result = await api.check(ctx);
      setLastCheck(result);
      if (openRef.current?.sessionId !== app.sessionId) return; // user already left the app
      if (result.kind === 'label_prompt') setLabelPrompt(result);
      if (result.kind === 'intervention') setIntervention(result.intervention);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      checkingRef.current = false;
      setChecking(false);
      refresh();
    }
  }, [locationMode, batteryLevel, onWifi, refresh]);

  // Every five simulated minutes of use, sense and check again.
  useEffect(() => {
    if (!openApp || overlayRef.current) return;
    if (simNow - openApp.lastCheckAt >= CHECK_INTERVAL_SIM_MS) {
      const updated = { ...openApp, lastCheckAt: simNow };
      setOpenApp(updated);
      runCheck(updated, 'periodic');
    }
  }, [simNow, openApp, runCheck]);

  const launchApp = (appId: string) => {
    const app: OpenApp = { appId, sessionId: `s_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, startedAt: simNow, lastCheckAt: simNow };
    setOpenApp(app);
    setGuardOpen(false);
    runCheck(app, 'launch');
  };

  const closeApp = useCallback(() => {
    const app = openRef.current;
    if (app) api.endSession(app.sessionId, simRef.current).catch(() => {});
    setOpenApp(null);
    setLabelPrompt(null);
    setIntervention(null);
    refresh();
  }, [refresh]);

  const answerPrompt = async (overuse: boolean | null) => {
    if (!labelPrompt) return;
    setLabelPrompt(null);
    setServer(await api.answerPrompt(labelPrompt.promptId, overuse));
  };

  const finishIntervention = async (feedback: 'agree' | 'disagree' | null, response: 'leave' | 'continue') => {
    if (!intervention) return;
    const iv = intervention;
    setIntervention(null);
    await api.respond(iv.id, feedback, response, simRef.current);
    if (response === 'leave') {
      setOpenApp(null); // app_access = exited (session ended server-side)
    } else if (openRef.current) {
      setOpenApp({ ...openRef.current, lastCheckAt: simRef.current });
    }
    refresh();
  };

  const jumpTo = (target: number) => {
    if (openRef.current) closeApp();
    setSimNow(target);
    api.clock(target).then(refresh).catch(() => {});
  };

  if (!server || !simNow) return <div className="loading">Connecting to server…</div>;

  return (
    <div className="layout">
      <Phone
        server={server}
        simNow={simNow}
        batteryLevel={batteryLevel}
        onWifi={onWifi}
        openApp={openApp}
        guardOpen={guardOpen}
        checking={checking}
        labelPrompt={labelPrompt}
        intervention={intervention}
        onLaunch={launchApp}
        onHome={() => { closeApp(); setGuardOpen(false); }}
        onOpenGuard={() => { if (openApp) closeApp(); setGuardOpen(true); }}
        onAnswerPrompt={answerPrompt}
        onFinishIntervention={finishIntervention}
        onStateChange={setServer}
        refresh={refresh}
      />
      <SidePanel
        server={server}
        simNow={simNow}
        speed={speed}
        setSpeed={setSpeed}
        locationMode={locationMode}
        setLocationMode={setLocationMode}
        batteryLevel={batteryLevel}
        setBatteryLevel={setBatteryLevel}
        onWifi={onWifi}
        setOnWifi={setOnWifi}
        lastCheck={lastCheck}
        error={error}
        jumpTo={jumpTo}
        onReset={async () => { closeApp(); const s = await api.reset(); setServer(s); setSimNow(s.simNow); }}
      />
    </div>
  );
}
