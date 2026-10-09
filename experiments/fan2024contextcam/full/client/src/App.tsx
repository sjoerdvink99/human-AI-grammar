import { useEffect, useRef, useState } from 'react';
import { api, svgToDataUrl } from './api.ts';
import { DEFAULT_SENSORS, FACIAL_EXPRESSIONS, loadPhoto, readSensors, sampleSensors, type SensorSettings } from './sensors.ts';
import {
  CONTEXT_KEYS,
  EDITING_METHOD_LABELS,
  type ContextRecord,
  type ContextSelection,
  type EditingMethod,
  type ImageArtifact,
  type Preferences,
  type RelevanceVector,
} from '../../shared/types.ts';

// ---------------- chat items ----------------
type ChoicePurpose = 'themes' | 'photo' | 'future';
type ThemeParams = Parameters<typeof api.themes>[0];
type Item = { id: number } & (
  | { type: 'user'; text: string }
  | { type: 'agent'; agent: string; label: string; text: string }
  | {
      type: 'context';
      title: string;
      context: ContextRecord;
      standard_vector?: RelevanceVector;
      vice_vector?: RelevanceVector;
      selected?: ContextSelection;
      alternate?: ContextSelection;
    }
  | { type: 'choices'; purpose: ChoicePurpose; items: string[]; chosen?: number; params: ThemeParams }
  | {
      type: 'image';
      version: number;
      image: ImageArtifact;
      caption?: string;
      prompts?: { positive_prompt: string; negative_prompt: string };
      edit?: { editing_model: EditingMethod; edit_prompt: string; revision_idea: string };
    }
  | { type: 'photo'; dataUrl: string; description?: string }
  | { type: 'photo_edit'; image: ImageArtifact; editing_model: EditingMethod; edit_prompt: string }
  | { type: 'suggestions'; items: string[] }
  | { type: 'prefs'; preferences: Preferences }
  | { type: 'error'; text: string; retry?: () => void }
  | { type: 'note'; text: string }
);
type NewItem = Item extends infer T ? (T extends Item ? Omit<T, 'id'> : never) : never;

const AGENT = {
  tool_1: 'Context sensing',
  model_1: 'Context Selector',
  model_2: 'Topic Agent',
  model_3: 'Artist Agent',
  model_4: 'Tool Manager',
  model_5: 'Personalization Agent',
  model_6: 'Image model',
  model_7: 'Editing model',
  model_8: 'Vision model',
};

let nextId = 1;

// Mutable session state, named after the design identifiers.
interface Session {
  request?: string;
  image_ideation?: string; // image_ideation_1 or future_ideation_1 (see NOTES.md)
  image_ideation_source?: 'image' | 'future';
  images: ImageArtifact[]; // image_1 versions (process 3 loop keeps every round)
  current: number; // index of the current image_1 version
  image_caption?: string;
  photo?: { dataUrl: string; width: number; height: number; description?: string };
}

export default function App() {
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [mode, setMode] = useState<'edit' | 'advice'>('edit');
  const [preferences, setPreferences] = useState<Preferences | null>(null);
  const [personalize, setPersonalize] = useState(true);
  const [drawer, setDrawer] = useState<'sensors' | 'prefs' | null>(null);
  const [sensors, setSensors] = useState<SensorSettings>(() => {
    try {
      return { ...DEFAULT_SENSORS, ...JSON.parse(localStorage.getItem('sensors') || '{}') };
    } catch {
      return DEFAULT_SENSORS;
    }
  });
  const [, force] = useState(0);
  const sess = useRef<Session>({ images: [], current: -1 });
  const chatEnd = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [finished, setFinished] = useState(false);

  useEffect(() => {
    api.getPreferences().then((r) => setPreferences(r.preferences)).catch(() => {});
  }, []);
  useEffect(() => localStorage.setItem('sensors', JSON.stringify(sensors)), [sensors]);
  useEffect(() => chatEnd.current?.scrollIntoView({ behavior: 'smooth' }), [items, busy]);

  const push = (it: NewItem) => {
    const id = nextId++;
    setItems((xs) => [...xs, { ...it, id } as Item]);
    return id;
  };
  const patch = (id: number, p: Partial<Item>) => setItems((xs) => xs.map((x) => (x.id === id ? ({ ...x, ...p } as Item) : x)));

  /** Run one generative flow with loading state and a retry affordance on failure. */
  const run = async (label: string, fn: () => Promise<void>, retry?: () => void) => {
    if (busy) return;
    try {
      await fn();
    } catch (e) {
      push({ type: 'error', text: `${label} failed: ${(e as Error).message}`, retry });
    } finally {
      setBusy(null);
      force((n) => n + 1);
    }
  };

  const sense = async (title: string) => {
    setBusy(`${AGENT.tool_1}: collecting context…`);
    const { context } = await api.extractContext(await readSensors(sensors));
    const cardId = push({ type: 'context', title, context });
    return { context, cardId };
  };

  // ---------------- Process 1 / Process 7: theme recommendation ----------------
  const recommend = (request: string) =>
    run(
      'Recommendation',
      async () => {
        push({ type: 'user', text: request });
        sess.current.request = request;
        const personalized = !!preferences && personalize;
        if (!personalized) {
          // Process 1: request_1 → [tool_1 extract] → context_1 → [model_1 assign] → vectors → [model_1 select] → [model_2 generate]~ → themes_1*
          const { context, cardId } = await sense('context_1');
          setBusy(`${AGENT.model_1}: scoring relevance…`);
          const vec = await api.assign({ request, context });
          patch(cardId, vec);
          setBusy(`${AGENT.model_1}: selecting context…`);
          const sel = await api.select({ kind: 'default', request, context, ...vec });
          patch(cardId, { selected: sel.selected_context, alternate: sel.alternate_context });
          setBusy(`${AGENT.model_2}: proposing themes…`);
          const params: ThemeParams = { kind: 'default', request, selected_context: sel.selected_context, alternate_context: sel.alternate_context };
          const { themes } = await api.themes(params);
          push({ type: 'choices', purpose: 'themes', items: themes, params });
        } else {
          // Process 7: preferences_1 + future_request_1 → [tool_1 extract] → [model_1 select] → [model_2 generate]~ → future_themes_1*
          const { context, cardId } = await sense('future_context_1');
          setBusy(`${AGENT.model_1}: selecting context with your preferences…`);
          const sel = await api.select({ kind: 'future', request, context, preferences: preferences! });
          patch(cardId, { selected: sel.selected_context });
          setBusy(`${AGENT.model_2}: proposing personalized themes…`);
          const params: ThemeParams = { kind: 'future', request, selected_context: sel.selected_context, preferences: preferences! };
          const { themes } = await api.themes(params);
          push({ type: 'choices', purpose: 'future', items: themes, params });
        }
      },
      () => recommend(request),
    );

  const regenerateChoices = (it: Extract<Item, { type: 'choices' }>) =>
    run('Regeneration', async () => {
      setBusy(`${AGENT.model_2}: regenerating…`);
      const { themes } = await api.themes(it.params);
      patch(it.id, { items: themes });
    });

  // ---------------- human select on a collection (processes 2, 5, 7) ----------------
  const pick = (it: Extract<Item, { type: 'choices' }>, idx: number) => {
    if (it.chosen !== undefined || busy) return;
    patch(it.id, { chosen: idx });
    const choice = it.items[idx];
    if (it.purpose === 'themes') developTheme(choice);
    else if (it.purpose === 'future') developFutureTheme(choice, it.params.preferences!);
    else adaptPhoto(choice);
  };

  // Process 2: topic_1 → [model_2 expand]~ → topic_idea_1 → [model_3 expand]~ → image_ideation_1
  const developTheme = (topic: string) =>
    run(
      'Theme development',
      async () => {
        push({ type: 'user', text: `Let's go with: ${topic}` });
        setBusy(`${AGENT.model_2}: elaborating the theme…`);
        const { topic_idea } = await api.expandTopic(topic);
        push({ type: 'agent', agent: AGENT.model_2, label: 'topic_idea', text: topic_idea });
        setBusy(`${AGENT.model_3}: developing the image idea…`);
        const { text } = await api.ideation({ kind: 'image', topic_idea });
        push({ type: 'agent', agent: AGENT.model_3, label: 'image_ideation', text });
        sess.current.image_ideation = text;
        sess.current.image_ideation_source = 'image';
        push({ type: 'note', text: 'Tap “Paint” or tell me how to paint it (e.g. “paint it as a watercolor”).' });
      },
      () => developTheme(topic),
    );

  // Process 7: future_topic_1 → [model_3 expand]~ → future_ideation_1
  const developFutureTheme = (topic: string, prefs: Preferences) =>
    run(
      'Personalized idea',
      async () => {
        push({ type: 'user', text: `Let's go with: ${topic}` });
        setBusy(`${AGENT.model_3}: developing a personalized idea…`);
        const { text } = await api.ideation({ kind: 'future', future_topic: topic, preferences: prefs });
        push({ type: 'agent', agent: AGENT.model_3, label: 'future_ideation', text });
        sess.current.image_ideation = text;
        sess.current.image_ideation_source = 'future';
        push({ type: 'note', text: 'Tap “Paint” to turn this idea into an image.' });
      },
      () => developFutureTheme(topic, prefs),
    );

  // Process 2 (cont.): image_ideation_1 + paint_request_1 → [model_4 translate]~ → prompts → [model_6 generate]~ → image_1 → [model_8 translate]~ → image_caption_1
  const paint = (paint_request: string) =>
    run(
      'Painting',
      async () => {
        const ideation = sess.current.image_ideation;
        if (!ideation) throw new Error('choose a theme first');
        push({ type: 'user', text: paint_request });
        setBusy(`${AGENT.model_4}: writing diffusion prompts…`);
        const prompts = await api.diffusionPrompts({ image_ideation: ideation, paint_request });
        await generateFromPrompts(prompts);
      },
      () => paint(paint_request),
    );

  const generateFromPrompts = async (prompts: { positive_prompt: string; negative_prompt: string }) => {
    setBusy(`${AGENT.model_6}: painting… (this can take a minute)`);
    const { image } = await api.generateImage(prompts);
    const s = sess.current;
    s.images = [...s.images, image];
    s.current = s.images.length - 1;
    const id = push({ type: 'image', version: s.images.length, image, prompts });
    setBusy(`${AGENT.model_8}: describing the image…`);
    const { text } = await api.describe({ svg: image.data });
    s.image_caption = text;
    patch(id, { caption: text });
    setMode('edit');
  };

  const regenerateImage = (prompts: { positive_prompt: string; negative_prompt: string }) =>
    run('Regeneration', () => generateFromPrompts(prompts));

  // Process 3 (loop): image_1 + edit_instruction_1 → [model_3 expand]~ → revision_idea_1 → [model_4 select] → editing_model_1 → [model_4 translate]~ → edit_prompt_1 → [model_7 modify]~ → image_1
  const editImage = (edit_instruction: string) =>
    run(
      'Edit',
      async () => {
        const s = sess.current;
        const image = s.images[s.current];
        if (!image) throw new Error('no image yet');
        push({ type: 'user', text: edit_instruction });
        setBusy(`${AGENT.model_3}: revising the idea…`);
        const { text: revision_idea } = await api.ideation({ kind: 'revision', image_svg: image.data, edit_instruction });
        push({ type: 'agent', agent: AGENT.model_3, label: 'revision_idea', text: revision_idea });
        setBusy(`${AGENT.model_4}: choosing an editing method…`);
        const { editing_model } = await api.editMethod({ idea: revision_idea, image_kind: 'generated' });
        setBusy(`${AGENT.model_4}: writing the edit prompt (${editing_model})…`);
        const { edit_prompt } = await api.editPrompt({ idea: revision_idea, editing_model });
        setBusy(`${AGENT.model_7}: applying ${EDITING_METHOD_LABELS[editing_model].toLowerCase()}…`);
        const { image: edited } = await api.editImage({ image, editing_model, edit_prompt });
        s.images = [...s.images, edited];
        s.current = s.images.length - 1;
        push({ type: 'image', version: s.images.length, image: edited, edit: { editing_model, edit_prompt, revision_idea } });
      },
      () => editImage(edit_instruction),
    );

  const revertTo = (version: number) => {
    sess.current.current = version - 1;
    push({ type: 'note', text: `Continuing from version ${version}.` });
    force((n) => n + 1);
  };

  // Process 4: image_1 + image_caption_1 + advice_request_1 → [model_3 generate]~ → suggestions_1*
  const advise = (advice_request: string) =>
    run(
      'Advice',
      async () => {
        const s = sess.current;
        const image = s.images[s.current];
        if (!image) throw new Error('no image yet');
        push({ type: 'user', text: advice_request });
        setBusy(`${AGENT.model_3}: thinking of ideas…`);
        const { suggestions } = await api.advice({ svg: image.data, image_caption: s.image_caption, advice_request });
        push({ type: 'suggestions', items: suggestions });
      },
      () => advise(advice_request),
    );

  // Process 5: photo_1 + photo_request_1 → tool_1 → model_8 → model_1 assign/select → model_2 generate → (human select) …
  const onPhoto = async (file: File) => {
    try {
      const p = await loadPhoto(file);
      sess.current.photo = p;
      push({ type: 'photo', dataUrl: p.dataUrl });
      push({ type: 'note', text: 'What would you like to do with this photo? (e.g. “give me ideas to make it more festive”)' });
      force((n) => n + 1);
    } catch (e) {
      push({ type: 'error', text: (e as Error).message });
    }
  };

  const photoIdeas = (photo_request: string) =>
    run(
      'Photo suggestions',
      async () => {
        const photo = sess.current.photo;
        if (!photo) throw new Error('upload a photo first');
        push({ type: 'user', text: photo_request });
        const { context, cardId } = await sense('context_2');
        setBusy(`${AGENT.model_8}: looking at your photo…`);
        const { text: photo_description } = await api.describe({ photo: photo.dataUrl });
        photo.description = photo_description;
        setItems((xs) => xs.map((x) => (x.type === 'photo' && x.dataUrl === photo.dataUrl ? { ...x, description: photo_description } : x)));
        setBusy(`${AGENT.model_1}: scoring relevance…`);
        const vec = await api.assign({ context, photo_description, request: photo_request });
        patch(cardId, vec);
        setBusy(`${AGENT.model_1}: selecting context…`);
        const sel = await api.select({ kind: 'photo', context, ...vec, photo_description });
        patch(cardId, { selected: sel.selected_context });
        setBusy(`${AGENT.model_2}: suggesting adaptations…`);
        const params: ThemeParams = { kind: 'photo', selected_context: sel.selected_context, photo_description };
        const { themes } = await api.themes(params);
        push({ type: 'choices', purpose: 'photo', items: themes, params });
      },
      () => photoIdeas(photo_request),
    );

  const adaptPhoto = (photo_topic: string) =>
    run(
      'Photo edit',
      async () => {
        const photo = sess.current.photo;
        if (!photo?.description) throw new Error('photo missing');
        push({ type: 'user', text: `Let's do: ${photo_topic}` });
        setBusy(`${AGENT.model_3}: planning the change…`);
        const { text: photo_ideation } = await api.ideation({ kind: 'photo', photo_description: photo.description, photo_topic });
        push({ type: 'agent', agent: AGENT.model_3, label: 'photo_ideation', text: photo_ideation });
        setBusy(`${AGENT.model_4}: choosing an editing method…`);
        const { editing_model } = await api.editMethod({ idea: photo_ideation, image_kind: 'photo' });
        setBusy(`${AGENT.model_4}: writing the edit prompt…`);
        const { edit_prompt } = await api.editPrompt({ idea: photo_ideation, editing_model });
        setBusy(`${AGENT.model_7}: editing your photo…`);
        const { image } = await api.editImage({
          photo: photo.dataUrl,
          width: photo.width,
          height: photo.height,
          photo_description: photo.description,
          editing_model,
          edit_prompt,
        });
        push({ type: 'photo_edit', image, editing_model, edit_prompt });
        sess.current.photo = undefined;
      },
      () => adaptPhoto(photo_topic),
    );

  // Process 6: conversation_history_1 → [model_5 extract]~ → preferences_1
  const finish = () =>
    run('Preference extraction', async () => {
      const conversation_history = transcript(items);
      if (!conversation_history.trim()) throw new Error('nothing to summarise yet');
      setBusy(`${AGENT.model_5}: summarising your preferences…`);
      const { preferences: p } = await api.extractPreferences(conversation_history);
      setPreferences(p);
      push({ type: 'prefs', preferences: p });
      setFinished(true);
    });

  const newConversation = () => {
    sess.current = { images: [], current: -1 };
    setItems([]);
    setFinished(false);
    setInput('');
  };

  // ---------------- composer routing ----------------
  const s = sess.current;
  const hasImage = s.current >= 0;
  const phase: 'photo' | 'image' | 'paint' | 'request' = s.photo && !s.photo.description ? 'photo' : hasImage ? 'image' : s.image_ideation ? 'paint' : 'request';
  const placeholder = {
    photo: 'Ask for ideas for this photo…',
    image: mode === 'edit' ? 'Describe a change, e.g. “add a red kite in the sky”' : 'Ask for advice, e.g. “what could make it cozier?”',
    paint: 'How should I paint it? e.g. “paint it in watercolor”',
    request: 'Ask for something to paint…',
  }[phase];

  const send = () => {
    const text = input.trim();
    if (!text || busy) return;
    setInput('');
    if (phase === 'photo') photoIdeas(text);
    else if (phase === 'image') (mode === 'edit' ? editImage : advise)(text);
    else if (phase === 'paint') paint(text);
    else recommend(text);
  };

  const personalized = !!preferences && personalize;

  return (
    <div className="stage">
      <div className="phone">
        <header>
          <div>
            <strong>Muse</strong>
            <span className="sub">context-aware co-creation</span>
          </div>
          <div className="hdr-btns">
            <button title="Context sensors" onClick={() => setDrawer(drawer === 'sensors' ? null : 'sensors')}>📡</button>
            <button title="Preferences" onClick={() => setDrawer(drawer === 'prefs' ? null : 'prefs')}>
              👤{preferences ? '•' : ''}
            </button>
          </div>
        </header>

        <main className="chat">
          {items.length === 0 && (
            <div className="welcome">
              <p>Hi! I can suggest things to paint based on where you are, the weather, what's on your screen, your mood and your music.</p>
              <p>
                Tap <b>Recommend</b>, type a request, or upload a photo with <b>Photo</b>.
                {personalized && ' Recommendations are personalized with your saved preferences.'}
              </p>
              <p className="hint">Set or simulate sensor readings with 📡.</p>
            </div>
          )}
          {items.map((it) => (
            <ChatItem
              key={it.id}
              it={it}
              busy={!!busy}
              currentVersion={s.current + 1}
              onPick={pick}
              onRegenerateChoices={regenerateChoices}
              onRegenerateImage={regenerateImage}
              onRevert={revertTo}
              onUseSuggestion={(t) => {
                setMode('edit');
                setInput(t);
              }}
              onNewConversation={newConversation}
            />
          ))}
          {busy && (
            <div className="bubble agent typing">
              <span className="dots">
                <i />
                <i />
                <i />
              </span>{' '}
              {busy}
            </div>
          )}
          <div ref={chatEnd} />
        </main>

        <nav className="chips">
          <button disabled={!!busy || finished} onClick={() => recommend(input.trim() || 'Recommend something to paint')}>
            🎨 Recommend{personalized ? ' ★' : ''}
          </button>
          <button disabled={!!busy || finished || phase !== 'paint'} onClick={() => paint(input.trim() || 'Paint it')}>
            🖌 Paint
          </button>
          <button disabled={!!busy || finished || !hasImage} onClick={() => advise(input.trim() || 'What could I add or change?')}>
            💡 Advice
          </button>
          <button disabled={!!busy || finished} onClick={() => fileInput.current?.click()}>
            📷 Photo
          </button>
          <button disabled={!!busy || finished || items.length === 0} onClick={finish}>
            ✓ Finish
          </button>
          <input
            ref={fileInput}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onPhoto(f);
              e.target.value = '';
            }}
          />
        </nav>

        <footer className="composer">
          {phase === 'image' && (
            <div className="mode">
              <button className={mode === 'edit' ? 'on' : ''} onClick={() => setMode('edit')}>
                Edit
              </button>
              <button className={mode === 'advice' ? 'on' : ''} onClick={() => setMode('advice')}>
                Advice
              </button>
            </div>
          )}
          <textarea
            value={input}
            disabled={finished}
            placeholder={finished ? 'Conversation finished' : placeholder}
            rows={1}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
          />
          <button className="send" disabled={!!busy || !input.trim() || finished} onClick={send}>
            ➤
          </button>
        </footer>

        {drawer === 'sensors' && <SensorsDrawer sensors={sensors} setSensors={setSensors} onClose={() => setDrawer(null)} />}
        {drawer === 'prefs' && (
          <div className="drawer">
            <h3>Your preferences</h3>
            {preferences ? (
              <>
                <PrefsView p={preferences} />
                <label className="row">
                  <input type="checkbox" checked={personalize} onChange={(e) => setPersonalize(e.target.checked)} /> Personalize recommendations
                </label>
                <button
                  onClick={async () => {
                    await api.clearPreferences();
                    setPreferences(null);
                  }}
                >
                  Forget preferences
                </button>
              </>
            ) : (
              <p className="hint">No preferences yet. Tap ✓ Finish at the end of a conversation to save them.</p>
            )}
            <button className="close" onClick={() => setDrawer(null)}>
              Close
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------- components ----------------

function ChatItem(props: {
  it: Item;
  busy: boolean;
  currentVersion: number;
  onPick: (it: Extract<Item, { type: 'choices' }>, i: number) => void;
  onRegenerateChoices: (it: Extract<Item, { type: 'choices' }>) => void;
  onRegenerateImage: (p: { positive_prompt: string; negative_prompt: string }) => void;
  onRevert: (v: number) => void;
  onUseSuggestion: (t: string) => void;
  onNewConversation: () => void;
}) {
  const { it } = props;
  switch (it.type) {
    case 'user':
      return <div className="bubble user">{it.text}</div>;
    case 'agent':
      return (
        <div className="bubble agent">
          <div className="who">
            {it.agent} <code>{it.label}</code>
          </div>
          {it.text}
        </div>
      );
    case 'note':
      return <div className="note">{it.text}</div>;
    case 'error':
      return (
        <div className="bubble error">
          {it.text}
          {it.retry && (
            <button disabled={props.busy} onClick={it.retry}>
              Retry
            </button>
          )}
        </div>
      );
    case 'context':
      return <ContextCard it={it} />;
    case 'choices': {
      const title = { themes: 'Three themes for you', future: 'Personalized themes', photo: 'Ideas for your photo' }[it.purpose];
      const label = { themes: 'themes', future: 'future_themes', photo: 'photo_suggestions' }[it.purpose];
      return (
        <div className="bubble agent wide">
          <div className="who">
            {AGENT.model_2} <code>{label}</code>
          </div>
          <div className="title">{title}</div>
          <div className="cards">
            {it.items.map((t, i) => (
              <button
                key={i}
                className={`card ${it.chosen === i ? 'chosen' : ''} ${it.chosen !== undefined && it.chosen !== i ? 'dim' : ''}`}
                disabled={props.busy || it.chosen !== undefined}
                onClick={() => props.onPick(it, i)}
              >
                <span className="num">{i + 1}</span>
                {t}
              </button>
            ))}
          </div>
          {it.chosen === undefined && (
            <button className="link" disabled={props.busy} onClick={() => props.onRegenerateChoices(it)}>
              ↻ Suggest others
            </button>
          )}
        </div>
      );
    }
    case 'image': {
      const isCurrent = it.version === props.currentVersion;
      return (
        <div className={`bubble agent wide imagebox ${isCurrent ? 'current' : ''}`}>
          <div className="who">
            {it.edit ? AGENT.model_7 : AGENT.model_6} <code>image v{it.version}</code>
            {isCurrent && <span className="badge">current</span>}
          </div>
          <img src={svgToDataUrl(it.image.data)} alt={it.caption ?? `image version ${it.version}`} />
          {it.caption && (
            <p className="caption">
              <code>image_caption</code> {it.caption}
            </p>
          )}
          {it.edit && (
            <p className="caption">
              <span className="chip-sm">{EDITING_METHOD_LABELS[it.edit.editing_model]}</span>
            </p>
          )}
          <details>
            <summary>Prompts</summary>
            {it.prompts && (
              <>
                <p>
                  <b>positive_prompt:</b> {it.prompts.positive_prompt}
                </p>
                <p>
                  <b>negative_prompt:</b> {it.prompts.negative_prompt}
                </p>
              </>
            )}
            {it.edit && (
              <>
                <p>
                  <b>editing_model:</b> {it.edit.editing_model}
                </p>
                <p>
                  <b>edit_prompt:</b> {it.edit.edit_prompt}
                </p>
              </>
            )}
          </details>
          <div className="actions">
            {it.prompts && (
              <button className="link" disabled={props.busy} onClick={() => props.onRegenerateImage(it.prompts!)}>
                ↻ Regenerate
              </button>
            )}
            {!isCurrent && (
              <button className="link" disabled={props.busy} onClick={() => props.onRevert(it.version)}>
                ↩ Continue from this version
              </button>
            )}
            <a className="link" download={`image-v${it.version}.svg`} href={svgToDataUrl(it.image.data)}>
              ⤓ Save
            </a>
          </div>
        </div>
      );
    }
    case 'photo':
      return (
        <div className="bubble user wide imagebox">
          <img src={it.dataUrl} alt="uploaded photo" />
          {it.description && (
            <p className="caption">
              <code>photo_description</code> {it.description}
            </p>
          )}
        </div>
      );
    case 'photo_edit':
      return (
        <div className="bubble agent wide imagebox">
          <div className="who">
            {AGENT.model_7} <code>photo_edit</code>
          </div>
          <img src={svgToDataUrl(it.image.data)} alt="edited photo" />
          <p className="caption">
            <span className="chip-sm">{EDITING_METHOD_LABELS[it.editing_model]}</span> {it.edit_prompt}
          </p>
          <a className="link" download="photo-edit.svg" href={svgToDataUrl(it.image.data)}>
            ⤓ Save
          </a>
        </div>
      );
    case 'suggestions':
      return (
        <div className="bubble agent wide">
          <div className="who">
            {AGENT.model_3} <code>suggestions</code>
          </div>
          <ul className="suggestions">
            {it.items.map((t, i) => (
              <li key={i}>
                {t}{' '}
                <button className="link" disabled={props.busy} onClick={() => props.onUseSuggestion(t)}>
                  use as edit
                </button>
              </li>
            ))}
          </ul>
        </div>
      );
    case 'prefs':
      return (
        <div className="bubble agent wide">
          <div className="who">
            {AGENT.model_5} <code>preferences</code>
          </div>
          <PrefsView p={it.preferences} />
          <p className="hint">Saved. Your next recommendations will use these.</p>
          <button onClick={props.onNewConversation}>Start a new conversation</button>
        </div>
      );
  }
}

function ContextCard({ it }: { it: Extract<Item, { type: 'context' }> }) {
  const keys = CONTEXT_KEYS.filter((k) => it.context[k]);
  return (
    <details className="ctx" open>
      <summary>
        {AGENT.tool_1} <code>{it.title}</code> · {keys.length} items
        {it.selected && ` · ${Object.keys(it.selected).length} selected`}
      </summary>
      <table>
        <tbody>
          {keys.map((k) => {
            const sel = it.selected && k in it.selected;
            const alt = it.alternate && k in it.alternate;
            return (
              <tr key={k} className={sel ? 'sel' : alt ? 'alt' : ''}>
                <th>{k.replace('_', ' ')}</th>
                <td className="val">{it.context[k]}</td>
                {it.standard_vector && (
                  <td className="bars" title={`standard ${it.standard_vector[k]?.toFixed(2)} · vice ${it.vice_vector?.[k]?.toFixed(2)}`}>
                    <span className="bar std" style={{ width: `${(it.standard_vector[k] ?? 0) * 100}%` }} />
                    <span className="bar vice" style={{ width: `${(it.vice_vector?.[k] ?? 0) * 100}%` }} />
                  </td>
                )}
                <td className="tag">{sel ? '●' : alt ? '◐' : ''}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {it.standard_vector && (
        <div className="legend">
          <span className="bar std" /> standard_vector <span className="bar vice" /> vice_vector · ● selected_context
          {it.alternate && ' · ◐ alternate_context'}
        </div>
      )}
    </details>
  );
}

function PrefsView({ p }: { p: Preferences }) {
  return (
    <div className="prefs">
      <p>{p.summary}</p>
      {(['subjects', 'styles', 'themes'] as const).map((k) => (
        <div key={k}>
          <b>{k}:</b>{' '}
          {p[k].map((x) => (
            <span key={x} className="chip-sm">
              {x}
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}

function SensorsDrawer(props: { sensors: SensorSettings; setSensors: (s: SensorSettings) => void; onClose: () => void }) {
  const { sensors: s, setSensors } = props;
  const set = (p: Partial<SensorSettings>) => setSensors({ ...s, ...p });
  return (
    <div className="drawer">
      <h3>Context sensors</h3>
      <p className="hint">Readings collected when you ask for recommendations. Time is read from the device automatically.</p>
      <label className="row">
        <input type="checkbox" checked={s.use_geolocation} onChange={(e) => set({ use_geolocation: e.target.checked })} /> Use device location
      </label>
      <label className="row">
        <input
          type="checkbox"
          checked={s.fetch_weather}
          disabled={!s.use_geolocation}
          onChange={(e) => set({ fetch_weather: e.target.checked })}
        />{' '}
        Fetch live weather (Open-Meteo)
      </label>
      <label>
        Location
        <input value={s.location_label} placeholder="e.g. riverside park" onChange={(e) => set({ location_label: e.target.value })} />
      </label>
      <label>
        Weather
        <input value={s.weather_manual} placeholder="e.g. light snow, 0°C" onChange={(e) => set({ weather_manual: e.target.value })} />
      </label>
      <label>
        Screen content
        <textarea rows={2} value={s.screen_content} placeholder="What's on your screen" onChange={(e) => set({ screen_content: e.target.value })} />
      </label>
      <label>
        Facial expression
        <select value={s.facial_expression} onChange={(e) => set({ facial_expression: e.target.value })}>
          {FACIAL_EXPRESSIONS.map((f) => (
            <option key={f} value={f}>
              {f || '(not detected)'}
            </option>
          ))}
        </select>
      </label>
      <label>
        Music playing
        <input value={s.music} placeholder="e.g. Clair de Lune" onChange={(e) => set({ music: e.target.value })} />
      </label>
      <div className="row">
        <button onClick={() => set(sampleSensors())}>🎲 Simulate readings</button>
        <button onClick={() => setSensors(DEFAULT_SENSORS)}>Clear</button>
      </div>
      <button className="close" onClick={props.onClose}>
        Close
      </button>
    </div>
  );
}

/** conversation_history_1: the full co-creation conversation as text. */
function transcript(items: Item[]): string {
  return items
    .map((it) => {
      switch (it.type) {
        case 'user':
          return `User: ${it.text}`;
        case 'agent':
          return `${it.agent} (${it.label}): ${it.text}`;
        case 'choices':
          return `Topic Agent offered: ${it.items.map((t, i) => `${i + 1}) ${t}`).join(' ')}${it.chosen !== undefined ? ` — user chose ${it.chosen + 1}` : ''}`;
        case 'image':
          return `[Image v${it.version}${it.edit ? `, edited with ${it.edit.editing_model}: ${it.edit.edit_prompt}` : ''}${it.prompts ? `, prompt: ${it.prompts.positive_prompt}` : ''}${it.caption ? `, caption: ${it.caption}` : ''}]`;
        case 'photo':
          return `[User uploaded a photo${it.description ? `: ${it.description}` : ''}]`;
        case 'photo_edit':
          return `[Edited photo: ${it.edit_prompt}]`;
        case 'suggestions':
          return `Artist Agent suggested: ${it.items.join(' | ')}`;
        default:
          return '';
      }
    })
    .filter(Boolean)
    .join('\n');
}
