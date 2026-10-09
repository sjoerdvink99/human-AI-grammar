import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { ExportedFile, Melody, MonoSample, PitchConstraints, PolySample, SamplingSettings } from '../shared/types.ts';
import type { ClusteringSettings } from '../shared/cluster.ts';
import type { ComposeOptions } from '../shared/polyphony.ts';
import { DEMO_PRIMERS } from './demoPrimers.ts';

export type Tab = 'generate' | 'explore' | 'clusters' | 'poly' | 'exports';
export type GlyphType = 'dot' | 'pianoroll' | 'contour' | 'chroma';

/** view_settings / polyphonic_view_settings: glyph and color encodings chosen by the composer */
export interface ViewSettings {
  glyph: GlyphType;
  colorBy: string;
  sizeBy: string;
}

export interface Session {
  id: number;
  primer: Melody;
  primerOrigin: string;
  settings: SamplingSettings;
  createdAt: string;
}

interface GenerationStatus {
  running: boolean;
  runsTotal: number;
  runsDone: number;
  log: { kind: 'ok' | 'error' | 'info'; text: string }[];
}

export interface AppState {
  tab: Tab;
  // process 1 / 6
  primer: Melody | null;
  primerOrigin: string;
  settings: SamplingSettings;
  sessions: Session[];
  samples: MonoSample[]; // monophonic_samples (current version of every session)
  sampleHistory: MonoSample[][]; // earlier versions, for reverting process 5
  activeSessions: number[];
  generation: GenerationStatus;
  // process 2
  viewSettings: ViewSettings;
  selectedIds: string[];
  markedIds: string[];
  // process 3
  clustering: ClusteringSettings;
  selectedClusters: number[];
  // process 5
  revisedFilters: PitchConstraints;
  // process 4
  composeOptions: ComposeOptions;
  polySamples: PolySample[];
  polySourceSignature: string;
  polyViewSettings: ViewSettings;
  polySelectedIds: string[];
  polyMarkedIds: string[];
  // exports (processes 2, 4) feeding process 6
  exports: ExportedFile[];

  set: (partial: Partial<AppState> | ((s: AppState) => Partial<AppState>)) => void;
}

const DIATONIC = [0, 2, 4, 5, 7, 9, 11];

export const useStore = create<AppState>()(
  persist(
    (set) => ({
      tab: 'generate',
      primer: DEMO_PRIMERS[0],
      primerOrigin: 'demo',
      settings: {
        models: ['variation', 'improvisation'],
        temperatures: [0.7, 1.3],
        samplesPerRun: 8,
        constraintsEnabled: false,
        constraints: { minPitch: 55, maxPitch: 84, allowedPitchClasses: DIATONIC },
      },
      sessions: [],
      samples: [],
      sampleHistory: [],
      activeSessions: [],
      generation: { running: false, runsTotal: 0, runsDone: 0, log: [] },
      viewSettings: { glyph: 'pianoroll', colorBy: 'model', sizeBy: 'none' },
      selectedIds: [],
      markedIds: [],
      clustering: { enabled: false, linkage: 'average', k: 4 },
      selectedClusters: [],
      revisedFilters: { minPitch: 55, maxPitch: 84, allowedPitchClasses: DIATONIC },
      composeOptions: { voiceCounts: [2, 3, 4], maxSnippets: 240, separateRegisters: false },
      polySamples: [],
      polySourceSignature: '',
      polyViewSettings: { glyph: 'pianoroll', colorBy: 'voices', sizeBy: 'none' },
      polySelectedIds: [],
      polyMarkedIds: [],
      exports: [],
      set: (partial) => set(partial as never),
    }),
    {
      name: 'system-x-music',
      version: 2,
      partialize: (s) => {
        const { generation: _g, set: _s, ...rest } = s;
        return rest;
      },
    },
  ),
);

export const getState = () => useStore.getState();
