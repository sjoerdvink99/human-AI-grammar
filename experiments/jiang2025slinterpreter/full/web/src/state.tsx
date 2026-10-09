// Shared application state. Selection identifiers follow the design:
// disease_1, primary_gene_1, partner_gene_1, suspect_path_1, group_genes_1*.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Bootstrap, InterpretivePath, KGNode, VersionData } from '../../shared/types.ts';
import { api } from './api.ts';

export type Tab = 'prepare' | 'explore' | 'refine' | 'compare';

interface AppState {
  boot: Bootstrap | null;
  refreshBoot: () => Promise<Bootstrap>;
  tab: Tab;
  setTab: (t: Tab) => void;
  nodeById: Map<string, KGNode>;
  activeId: number | null;
  active: VersionData | null;
  getVersion: (id: number) => Promise<VersionData>;
  setActive: (id: number) => Promise<void>;
  disease: string | null;
  setDisease: (d: string | null) => void;
  primaryGene: string | null;
  setPrimaryGene: (g: string | null) => void;
  partnerGene: string | null;
  setPartnerGene: (g: string | null) => void;
  suspectPath: InterpretivePath | null;
  setSuspectPath: (p: InterpretivePath | null) => void;
  groupGenes: string[];
  setGroupGenes: (g: string[]) => void;
  comparison: { from: number; to: number } | null;
  setComparison: (c: { from: number; to: number } | null) => void;
  inspectGene: string | null;
  setInspectGene: (g: string | null) => void;
}

const Ctx = createContext<AppState | null>(null);

export function useApp() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp outside provider');
  return v;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [boot, setBoot] = useState<Bootstrap | null>(null);
  const [tab, setTab] = useState<Tab>('prepare');
  const [active, setActiveData] = useState<VersionData | null>(null);
  const cache = useRef(new Map<number, VersionData>());
  const [disease, setDiseaseRaw] = useState<string | null>(null);
  const [primaryGene, setPrimaryGeneRaw] = useState<string | null>(null);
  const [partnerGene, setPartnerGene] = useState<string | null>(null);
  const [suspectPath, setSuspectPath] = useState<InterpretivePath | null>(null);
  const [groupGenes, setGroupGenes] = useState<string[]>([]);
  const [comparison, setComparison] = useState<{ from: number; to: number } | null>(null);
  const [inspectGene, setInspectGene] = useState<string | null>(null);

  const refreshBoot = useCallback(async () => {
    const b = await api.bootstrap();
    setBoot(b);
    return b;
  }, []);

  const getVersion = useCallback(async (id: number) => {
    const hit = cache.current.get(id);
    if (hit) return hit;
    const v = await api.version(id);
    cache.current.set(id, v);
    return v;
  }, []);

  useEffect(() => {
    refreshBoot().then((b) => {
      if (b.ready) setTab('explore');
    });
  }, [refreshBoot]);

  const activeId = boot?.activeVersion ?? null;
  useEffect(() => {
    if (activeId == null) {
      setActiveData(null);
      return;
    }
    getVersion(activeId).then(setActiveData);
  }, [activeId, getVersion, boot?.versions.length]);

  const setActive = useCallback(
    async (id: number) => {
      await api.setActive(id);
      await refreshBoot();
    },
    [refreshBoot],
  );

  const nodeById = useMemo(() => new Map((boot?.nodes ?? []).map((n) => [n.id, n])), [boot?.nodes]);

  const value: AppState = {
    boot, refreshBoot, tab, setTab, nodeById, activeId, active, getVersion, setActive,
    disease,
    setDisease: (d) => {
      setDiseaseRaw(d);
    },
    primaryGene,
    setPrimaryGene: (g) => {
      setPrimaryGeneRaw(g);
      setPartnerGene(null);
      setGroupGenes([]);
    },
    partnerGene, setPartnerGene, suspectPath, setSuspectPath, groupGenes, setGroupGenes, comparison, setComparison,
    inspectGene, setInspectGene,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const TYPE_COLORS: Record<string, string> = {
  Gene: '#3b6fb6',
  Pathway: '#e07b1a',
  BiologicalProcess: '#3f9a4a',
  CellularComponent: '#9c6bb0',
  MolecularFunction: '#d2474a',
  Drug: '#2c9c9a',
};

export const STATUS_LABEL: Record<string, string> = { train: 'known (train)', test: 'known (held-out)', novel: 'novel' };

export const fmt = (x: number, d = 3) => x.toFixed(d);
