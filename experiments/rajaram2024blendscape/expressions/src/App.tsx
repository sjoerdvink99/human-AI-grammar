import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from './api';
import { Choice, LiveThumb, PromptDetailsView, Rep, Slider, TextField } from './components';
import { demoFeed, fileFeed, webcamFeed } from './feeds';
import { p1FillBackgrounds, p2Blend, p3Upload, p4Restyle, p5EditRegion, p7Recall, type BlendResult } from './processes';
import { SceneCanvas, type SceneMode } from './SceneCanvas';
import { ParticipantExtractor } from './segmentation';
import { constrainLayout, layoutPreset, type LayoutPreset } from './tools';
import type {
  Background,
  CompositionSettings,
  EnvironmentState,
  Feed,
  FgObject,
  Participant,
  PromptDetails,
  Region,
  RestyleSettings,
  SavedDesign,
  VideoLayout,
} from './types';

type Tab = 'join' | 'blend' | 'upload' | 'restyle' | 'edit' | 'arrange' | 'history';
const TABS: { id: Tab; title: string; process: number }[] = [
  { id: 'join', title: 'Join', process: 1 },
  { id: 'blend', title: 'Blend', process: 2 },
  { id: 'upload', title: 'Upload', process: 3 },
  { id: 'restyle', title: 'Restyle', process: 4 },
  { id: 'edit', title: 'Edit region', process: 5 },
  { id: 'arrange', title: 'Arrange', process: 6 },
  { id: 'history', title: 'History', process: 7 },
];
const MODE: Record<Tab, SceneMode> = {
  join: 'view',
  blend: 'layout',
  upload: 'layout',
  restyle: 'view',
  edit: 'region',
  arrange: 'layout',
  history: 'view',
};

const ACTIVITIES = ['brainstorming session', 'team lunch', 'book club', 'study group', 'daily stand-up', 'game night'];
const THEMES = ['cozy cabin in the woods', 'rooftop garden at sunset', 'underwater research lab', 'retro 70s lounge', 'space station', 'library'];
const STYLES = ['illustrated', 'realistic', 'watercolor', 'low-poly', 'cartoon'] as const;
const PRESETS: readonly LayoutPreset[] = ['row', 'table', 'stage'];

interface TraceItem {
  t: number;
  step: string;
  output: string;
}

export default function App() {
  const extractor = useMemo(() => new ParticipantExtractor(), []);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [backgrounds1, setBackgrounds1] = useState<(Background & { hole: HTMLCanvasElement })[]>([]);
  const [backgrounds2, setBackgrounds2] = useState<Background[]>([]);
  const [layout, setLayout] = useState<VideoLayout>([]);
  const [layoutLabel, setLayoutLabel] = useState('video_layout_1');
  const [env, setEnv] = useState<EnvironmentState | null>(null);
  const [foreground, setForeground] = useState<FgObject[]>([]);
  const [sceneLabel, setSceneLabel] = useState('participants (no environment yet)');
  const [showFg, setShowFg] = useState(true);
  const [tab, setTab] = useState<Tab>('join');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [trace, setTrace] = useState<TraceItem[]>([]);
  const [history, setHistory] = useState<SavedDesign[]>([]);
  const [region, setRegion] = useState<Region | null>(null);

  // P2 inputs/outputs
  const [activity, setActivity] = useState(ACTIVITIES[0]);
  const [theme, setTheme] = useState(THEMES[0]);
  const [settings, setSettings] = useState<CompositionSettings>({ preserveBackgrounds: 0.35, feather: 24, style: 'illustrated', strength: 0.5 });
  const [blend, setBlend] = useState<Partial<BlendResult>>({});
  // P3
  const [uploaded, setUploaded] = useState<string | null>(null);
  const [activity2, setActivity2] = useState(ACTIVITIES[0]);
  const [theme2, setTheme2] = useState('');
  const [settings2, setSettings2] = useState<CompositionSettings>({ preserveBackgrounds: 0, feather: 0, style: 'illustrated', strength: 0.4 });
  const [upload, setUpload] = useState<{ promptDetails?: PromptDetails; imagePrompt?: string }>({});
  // P4
  const [restyleInstruction, setRestyleInstruction] = useState('');
  const [restyleSettings, setRestyleSettings] = useState<RestyleSettings>({ strength: 0.35, style: 'illustrated' });
  const [restyle, setRestyle] = useState<{ promptDetails?: PromptDetails; restylePrompt?: string }>({});
  // P5
  const [editInstruction, setEditInstruction] = useState('');

  const log = useCallback((step: string, output: string) => setTrace((t) => [{ t: Date.now(), step, output }, ...t].slice(0, 60)), []);

  // keep participants and layout in sync with feeds
  useEffect(() => {
    extractor.onChange = () => {
      const ps = extractor.participants;
      setParticipants(ps);
      setLayout((l) => {
        const ids = ps.map((p) => p.id);
        const same = l.length === ids.length && l.every((s) => ids.includes(s.participantId));
        return same ? l : layoutPreset('row', ids);
      });
    };
  }, [extractor]);

  useEffect(() => {
    api.history().then(setHistory).catch(() => {});
  }, []);

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  // ---------- P1 ----------
  const addFeed = (make: () => Promise<Feed> | Feed) =>
    run('Adding participant…', async () => {
      const feed = await make();
      log('video_feeds_1*', `+ ${feed.name}`);
      await extractor.add(feed);
      log('[tool_1 extract]', 'participants_1*');
    });

  const captureBackgrounds = () =>
    run('Extracting and filling backgrounds (model_2)…', async () => {
      log('[tool_1 extract]', 'participants_1* + video_backgrounds_1*');
      const b1 = extractor.captureBackgrounds();
      setBackgrounds1(b1);
      setBackgrounds2([]);
      setBackgrounds2(await p1FillBackgrounds(b1, log));
    });

  // ---------- P2 ----------
  const runBlend = () =>
    run('Generating blended environment…', async () => {
      log('[human specify]', 'meeting_activity_1 + meeting_theme_1 + composition_settings_1 + video_layout_1');
      setBlend({});
      const r = await p2Blend(
        { backgrounds: backgrounds2, activity, theme, settings, layout },
        log,
        (part) => setBlend((b) => ({ ...b, ...part })),
      );
      setEnv({ id: 'blended_environment', version: 1, image: r.environment });
      setForeground(r.foreground);
      setLayoutLabel('video_layout_1');
      setSceneLabel('blended_scene_1');
      setHistory((h) => [r.saved, ...h]);
    });

  // ---------- P3 ----------
  const runUpload = () =>
    run('Transforming uploaded environment (model_3)…', async () => {
      if (!uploaded) return;
      log('[human specify]', 'meeting_activity_2 + meeting_theme_2 + composition_settings_2 + video_layout_2');
      setUpload({});
      const r = await p3Upload(
        { uploaded, activity: activity2, theme: theme2, settings: settings2, participantCount: layout.length },
        log,
        (part) => setUpload((u) => ({ ...u, ...part })),
      );
      setEnv({ id: 'uploaded_environment', version: 2, image: r.environment });
      setForeground(r.foreground);
      setLayoutLabel('video_layout_2');
      setSceneLabel('uploaded_scene_1');
    });

  // ---------- P4 ----------
  const nextEnvLabel = env ? `${env.id}_${env.version + 1}` : '';
  const runRestyle = () =>
    run('Restyling environment (model_3)…', async () => {
      if (!env) return;
      log('[human specify]', 'restyle_instruction_1 + restyle_settings_1');
      setRestyle({});
      const r = await p4Restyle(
        { environment: env.image, instruction: restyleInstruction, settings: restyleSettings, outLabel: nextEnvLabel },
        log,
        (part) => setRestyle((u) => ({ ...u, ...part })),
      );
      setEnv({ ...env, version: env.version + 1, image: r.environment });
      setForeground(r.foreground);
      setSceneLabel(env.id === 'blended_environment' ? 'blended_scene_2' : `${env.id.replace('environment', 'scene')} (restyled)`);
    });

  // ---------- P5 ----------
  const runEdit = () =>
    run('Editing selected region (model_4)…', async () => {
      if (!env || !region) return;
      log('[human specify]', 'edit_instruction_1');
      const r = await p5EditRegion({ environment: env.image, region, instruction: editInstruction, outLabel: nextEnvLabel }, log);
      setEnv({ ...env, version: env.version + 1, image: r.environment });
      setForeground(r.foreground);
      setRegion(null);
      setSceneLabel(env.id === 'blended_environment' ? 'blended_scene_3' : `${env.id.replace('environment', 'scene')} (edited)`);
    });

  // ---------- P6 / layout specification on the scene ----------
  const onLayoutDraft = (l: VideoLayout) => {
    setLayout(l);
    if (tab === 'arrange') setLayoutLabel('video_layout_2');
  };
  const onLayoutCommit = (l: VideoLayout) => {
    const constrained = constrainLayout(l);
    setLayout(constrained);
    if (tab === 'arrange') {
      log('[human modify]', 'video_layout_2');
      log('[tool_1 modify]', 'video_layout_3');
      log('[tool_1 compose]', 'blended_scene_4');
      setLayoutLabel('video_layout_3');
      setSceneLabel(env?.id === 'blended_environment' ? 'blended_scene_4' : sceneLabel);
    }
  };
  const onRegion = (r: Region | null) => {
    if (r && !region) log('[human select]', 'edit_region_1');
    setRegion(r);
  };

  // ---------- P7 ----------
  const recall = (saved: SavedDesign) =>
    run('Recalling saved design…', async () => {
      log('[human select]', 'saved_design_1');
      const r = await p7Recall(
        saved,
        participants.map((p) => p.id),
        log,
      );
      // keep slots for participants not in the saved layout
      const missing = layoutPreset('row', participants.map((p) => p.id)).filter((s) => !r.layout.some((x) => x.participantId === s.participantId));
      setEnv({ id: 'recalled_environment', version: 1, image: r.environment });
      setLayout([...r.layout, ...missing]);
      setLayoutLabel('recalled_layout_1');
      setForeground([]);
      setSceneLabel('recalled_scene_1');
    });

  const noParticipants = participants.length === 0;

  return (
    <div className="app">
      <header>
        <h1>System X</h1>
        <p>Blend everyone's video backgrounds into one shared meeting space.</p>
      </header>
      <main>
        <section className="stage">
          <div className="stage-bar">
            <span className="pill">{sceneLabel}</span>
            {env && <span className="pill dim">{`${env.id}_${env.version}`}</span>}
            <span className="pill dim">{layoutLabel}</span>
            <label className="toggle">
              <input type="checkbox" checked={showFg} onChange={(e) => setShowFg(e.target.checked)} /> foreground objects ({foreground.length})
            </label>
          </div>
          <SceneCanvas
            environment={env?.image ?? null}
            participants={participants}
            layout={layout}
            foreground={foreground}
            showForeground={showFg}
            mode={busy ? 'view' : MODE[tab]}
            region={tab === 'edit' ? region : null}
            onLayoutDraft={onLayoutDraft}
            onLayoutCommit={onLayoutCommit}
            onRegion={onRegion}
            label={
              MODE[tab] === 'layout'
                ? 'Drag people to move them, drag the yellow corner to resize'
                : MODE[tab] === 'region'
                  ? 'Drag a rectangle over the part of the environment to change'
                  : ''
            }
          />
          {busy && (
            <div className="busy">
              <div className="spinner" /> {busy}
            </div>
          )}
          {error && (
            <div className="error" onClick={() => setError(null)}>
              {error} <small>(click to dismiss)</small>
            </div>
          )}
          <details className="trace" open>
            <summary>Process trace</summary>
            <ol>
              {trace.map((t) => (
                <li key={t.t + t.step + t.output}>
                  <code>{t.step}</code> → <code>{t.output}</code>
                </li>
              ))}
            </ol>
          </details>
        </section>

        <aside className="panel">
          <nav className="tabs">
            {TABS.map((t) => (
              <button key={t.id} className={t.id === tab ? 'on' : ''} onClick={() => setTab(t.id)} disabled={!!busy}>
                <small>{t.process}</small> {t.title}
              </button>
            ))}
          </nav>

          {tab === 'join' && (
            <div className="body">
              <h2>Participants</h2>
              <p className="hint">Each feed is segmented into a person cut-out and a background.</p>
              <div className="row">
                <button onClick={() => addFeed(webcamFeed)} disabled={!!busy}>+ Camera</button>
                <button onClick={() => addFeed(demoFeed)} disabled={!!busy}>+ Demo participant</button>
                <label className="button">
                  + Video / image
                  <input
                    type="file"
                    accept="video/*,image/*"
                    hidden
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) addFeed(() => fileFeed(f));
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
              <Rep id="participants_1*">
                <div className="grid">
                  {participants.map((p) => (
                    <figure key={p.id}>
                      <LiveThumb source={p.cutout} />
                      <figcaption>
                        {p.name}{' '}
                        <button className="link" onClick={() => extractor.remove(p.id)} disabled={!!busy}>remove</button>
                      </figcaption>
                    </figure>
                  ))}
                  {noParticipants && <p className="hint">No participants yet.</p>}
                </div>
              </Rep>
              <button className="primary" onClick={captureBackgrounds} disabled={!!busy || noParticipants}>
                Capture & fill backgrounds
              </button>
              {backgrounds1.length > 0 && (
                <Rep id="video_backgrounds_1*">
                  <div className="grid">
                    {backgrounds1.map((b) => (
                      <img key={b.participantId} src={b.image} className="thumb" />
                    ))}
                  </div>
                </Rep>
              )}
              {backgrounds2.length > 0 && (
                <Rep id="video_backgrounds_2*">
                  <div className="grid">
                    {backgrounds2.map((b) => (
                      <img key={b.participantId} src={b.image} className="thumb" />
                    ))}
                  </div>
                </Rep>
              )}
            </div>
          )}

          {tab === 'blend' && (
            <div className="body">
              <h2>Blend backgrounds into a shared space</h2>
              {backgrounds2.length === 0 && <p className="warn">Capture & fill backgrounds in Join first.</p>}
              <TextField label="meeting_activity" value={activity} onChange={setActivity} chips={ACTIVITIES} />
              <TextField label="meeting_theme" value={theme} onChange={setTheme} chips={THEMES} />
              <fieldset>
                <legend>composition_settings</legend>
                <Slider label="keep own backgrounds" min={0} max={1} step={0.05} value={settings.preserveBackgrounds} onChange={(v) => setSettings({ ...settings, preserveBackgrounds: v })} />
                <Slider label="mask feather (px)" min={0} max={60} step={2} value={settings.feather} onChange={(v) => setSettings({ ...settings, feather: v })} />
                <Choice label="style" value={settings.style as (typeof STYLES)[number]} options={STYLES} onChange={(v) => setSettings({ ...settings, style: v })} />
              </fieldset>
              <Choice
                label="video_layout (or drag on the scene)"
                value={'' as LayoutPreset}
                options={PRESETS}
                onChange={(v) => setLayout(layoutPreset(v, participants.map((p) => p.id)))}
              />
              <button className="primary" onClick={runBlend} disabled={!!busy || backgrounds2.length === 0 || !activity || !theme}>
                {blend.environment ? 'Generate again' : 'Generate blended space'}
              </button>
              {blend.maskedComposite && (
                <Rep id="masked_backgrounds_1*">
                  <img src={blend.maskedComposite} className="wide" />
                </Rep>
              )}
              {blend.promptDetails && (
                <Rep id="prompt_details_1">
                  <PromptDetailsView d={blend.promptDetails} />
                </Rep>
              )}
              {blend.generationPrompt && (
                <Rep id="generation_prompt_1">
                  <pre>{blend.generationPrompt}</pre>
                </Rep>
              )}
            </div>
          )}

          {tab === 'upload' && (
            <div className="body">
              <h2>Start from your own image</h2>
              <label className="button">
                Choose image…
                <input
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const r = new FileReader();
                    r.onload = () => setUploaded(String(r.result));
                    r.readAsDataURL(f);
                    e.target.value = '';
                  }}
                />
              </label>
              {uploaded && (
                <Rep id="uploaded_environment_1">
                  <img src={uploaded} className="wide" />
                </Rep>
              )}
              <TextField label="meeting_activity" value={activity2} onChange={setActivity2} chips={ACTIVITIES} />
              <TextField label="meeting_theme" value={theme2} onChange={setTheme2} placeholder="e.g. keep it, but make it winter" />
              <fieldset>
                <legend>composition_settings</legend>
                <Slider label="transformation strength" min={0} max={1} step={0.05} value={settings2.strength} onChange={(v) => setSettings2({ ...settings2, strength: v })} hint="low keeps the photo's layout, high reimagines it" />
                <Choice label="style" value={settings2.style as (typeof STYLES)[number]} options={STYLES} onChange={(v) => setSettings2({ ...settings2, style: v })} />
              </fieldset>
              <Choice label="video_layout (or drag on the scene)" value={'' as LayoutPreset} options={PRESETS} onChange={(v) => setLayout(layoutPreset(v, participants.map((p) => p.id)))} />
              <button className="primary" onClick={runUpload} disabled={!!busy || !uploaded || !activity2}>
                Transform & use
              </button>
              {upload.promptDetails && (
                <Rep id="prompt_details_2">
                  <PromptDetailsView d={upload.promptDetails} />
                </Rep>
              )}
              {upload.imagePrompt && (
                <Rep id="image_prompt_1">
                  <pre>{upload.imagePrompt}</pre>
                </Rep>
              )}
            </div>
          )}

          {tab === 'restyle' && (
            <div className="body">
              <h2>Restyle the whole environment</h2>
              {!env && <p className="warn">Generate or upload an environment first.</p>}
              <TextField label="restyle_instruction" value={restyleInstruction} onChange={setRestyleInstruction} multiline placeholder="e.g. make it night time with fairy lights" />
              <fieldset>
                <legend>restyle_settings</legend>
                <Slider label="strength" min={0} max={1} step={0.05} value={restyleSettings.strength} onChange={(v) => setRestyleSettings({ ...restyleSettings, strength: v })} hint="low keeps objects in place" />
                <Choice label="style" value={restyleSettings.style as (typeof STYLES)[number]} options={STYLES} onChange={(v) => setRestyleSettings({ ...restyleSettings, style: v })} />
              </fieldset>
              <button className="primary" onClick={runRestyle} disabled={!!busy || !env || !restyleInstruction.trim()}>
                Restyle
              </button>
              {restyle.promptDetails && (
                <Rep id="prompt_details_3">
                  <PromptDetailsView d={restyle.promptDetails} />
                </Rep>
              )}
              {restyle.restylePrompt && (
                <Rep id="restyle_prompt_1">
                  <pre>{restyle.restylePrompt}</pre>
                </Rep>
              )}
            </div>
          )}

          {tab === 'edit' && (
            <div className="body">
              <h2>Change one part</h2>
              {!env && <p className="warn">Generate or upload an environment first.</p>}
              <p className="hint">1. Drag a rectangle on the scene. 2. Say what should be there.</p>
              <Rep id="edit_region_1">
                {region ? (
                  <code>
                    x {Math.round(region.x)}, y {Math.round(region.y)}, {Math.round(region.w)}×{Math.round(region.h)} px
                  </code>
                ) : (
                  <span className="hint">nothing selected</span>
                )}
              </Rep>
              <TextField label="edit_instruction" value={editInstruction} onChange={setEditInstruction} multiline placeholder="e.g. a large window with a view of the mountains" />
              <button className="primary" onClick={runEdit} disabled={!!busy || !env || !region || !editInstruction.trim()}>
                Apply edit
              </button>
            </div>
          )}

          {tab === 'arrange' && (
            <div className="body">
              <h2>Arrange participants</h2>
              <p className="hint">Drag people on the scene. On release, positions are snapped to keep everyone inside the scene, at 4:3, and not hidden behind each other.</p>
              <Rep id={layoutLabel}>
                <table className="layout">
                  <thead>
                    <tr>
                      <th>participant</th>
                      <th>x</th>
                      <th>y</th>
                      <th>size</th>
                    </tr>
                  </thead>
                  <tbody>
                    {layout.map((s) => (
                      <tr key={s.participantId}>
                        <td>{participants.find((p) => p.id === s.participantId)?.name}</td>
                        <td>{s.x.toFixed(2)}</td>
                        <td>{s.y.toFixed(2)}</td>
                        <td>{s.h.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Rep>
            </div>
          )}

          {tab === 'history' && (
            <div className="body">
              <h2>Saved designs</h2>
              <Rep id="scene_history_1*">
                <div className="gallery">
                  {history.map((h) => (
                    <button key={h.id} className="card" onClick={() => recall(h)} disabled={!!busy}>
                      <img src={h.environment} />
                      <b>{h.theme}</b>
                      <small>
                        {h.activity} · {new Date(h.createdAt).toLocaleString()}
                      </small>
                    </button>
                  ))}
                  {history.length === 0 && <p className="hint">Designs generated in Blend are saved here.</p>}
                </div>
              </Rep>
            </div>
          )}
        </aside>
      </main>
    </div>
  );
}
