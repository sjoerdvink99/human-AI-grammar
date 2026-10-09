import JSZip from 'jszip';
import type { ExportItem, ExportedFile, GenerateEvent, GenerateRequest } from '../shared/types.ts';
import { MODEL_LABELS } from '../shared/types.ts';
import { midiFromVoices } from '../shared/midi.ts';
import { getState, useStore } from './store.ts';

/** Process 1 / 6 — calls the model generation endpoint and adds streamed samples as they arrive. */
export async function runGeneration(): Promise<void> {
  const s = getState();
  if (!s.primer || s.generation.running) return;
  const session = Math.max(0, ...s.sessions.map((x) => x.id)) + 1;
  const req: GenerateRequest = { primer: s.primer, settings: s.settings, session };
  const set = useStore.getState().set;
  set((st) => ({
    sessions: [...st.sessions, { id: session, primer: st.primer!, primerOrigin: st.primerOrigin, settings: st.settings, createdAt: new Date().toISOString() }],
    activeSessions: [session],
    sampleHistory: [],
    selectedIds: [],
    selectedClusters: [],
    generation: { running: true, runsTotal: 0, runsDone: 0, log: [{ kind: 'info', text: `Session ${session}: generating…` }] },
  }));
  const log = (kind: 'ok' | 'error' | 'info', text: string) =>
    set((st) => ({ generation: { ...st.generation, log: [...st.generation.log, { kind, text }] } }));
  try {
    const res = await fetch('/api/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(req) });
    if (!res.ok || !res.body) throw new Error((await res.json().catch(() => ({}))).error ?? `HTTP ${res.status}`);
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop() ?? '';
      for (const line of lines.filter(Boolean)) handleEvent(JSON.parse(line) as GenerateEvent, log);
    }
  } catch (e) {
    log('error', (e as Error).message);
  } finally {
    set((st) => ({ generation: { ...st.generation, running: false } }));
  }
}

function handleEvent(e: GenerateEvent, log: (k: 'ok' | 'error' | 'info', t: string) => void) {
  const set = useStore.getState().set;
  if (e.type === 'start') set((st) => ({ generation: { ...st.generation, runsTotal: e.runs } }));
  if (e.type === 'run') {
    set((st) => ({ samples: [...st.samples, ...e.samples], generation: { ...st.generation, runsDone: st.generation.runsDone + 1 } }));
    const moved = e.samples.reduce((a, s) => a + s.movedNotes, 0);
    log('ok', `${MODEL_LABELS[e.model]} @ T=${e.temperature}: ${e.samples.length} samples${e.dropped ? `, ${e.dropped} invalid dropped` : ''}${moved ? `, ${moved} notes moved by constraints` : ''}`);
  }
  if (e.type === 'error') {
    set((st) => ({ generation: { ...st.generation, runsDone: st.generation.runsDone + 1 } }));
    log('error', `${MODEL_LABELS[e.model]} @ T=${e.temperature}: ${e.message}`);
  }
  if (e.type === 'done') log('info', 'Done.');
}

/** [tool execute] — saves marked samples as MIDI files on the server and downloads them as a zip. */
export async function exportItems(items: ExportItem[], zipName: string): Promise<ExportedFile[]> {
  const res = await fetch('/api/export', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items }) });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `HTTP ${res.status}`);
  const { files } = (await res.json()) as { files: ExportedFile[] };
  const zip = new JSZip();
  for (const f of files) zip.file(f.filename, midiFromVoices(f.voices, f.id));
  const blob = await zip.generateAsync({ type: 'blob' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = zipName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  useStore.getState().set((st) => ({ exports: [...st.exports, ...files] }));
  return files;
}
