// Generates the synthetic demo inputs of process 1:
//   sl_graph_1, protein_kg_1, gene_sequences_1*, gene_descriptions_1*
// The real system would load a synthetic-lethality database, a protein knowledge
// graph, and public sequence/description data. None are available offline, so this
// script builds a seeded, biologically flavoured stand-in. Gene symbols and module
// memberships are loosely realistic; pairs, sequences and text are synthetic.
import fs from 'node:fs';
import path from 'node:path';
import type { KG, KGEdge, KGNode, SLGraph, SLPair } from '../../shared/types.ts';
import { mulberry32 } from '../util/random.ts';

const OUT = path.resolve(process.cwd(), 'data/raw');

interface Module {
  key: string;
  name: string;
  genes: string[];
  text: string;
  bp: string[];
  mf: string[];
  cc: string[];
  diseases: string[];
}

const MODULES: Module[] = [
  { key: 'HR', name: 'Homologous recombination', genes: ['BRCA1', 'BRCA2', 'PALB2', 'RAD51', 'RAD51C', 'RAD51D', 'BARD1', 'BRIP1', 'RAD52', 'XRCC2', 'XRCC3'],
    text: 'functions in homologous recombination repair of DNA double-strand breaks and maintenance of genome stability',
    bp: ['double-strand break repair via homologous recombination', 'response to DNA damage'], mf: ['DNA binding', 'protein binding'], cc: ['nucleus', 'chromosome'], diseases: ['Breast cancer', 'Ovarian cancer', 'Prostate cancer', 'Pancreatic cancer'] },
  { key: 'BER', name: 'Base excision repair', genes: ['PARP1', 'PARP2', 'XRCC1', 'POLB', 'LIG3', 'APEX1', 'OGG1', 'MUTYH', 'UNG'],
    text: 'participates in base excision repair and single-strand break repair of damaged DNA',
    bp: ['base-excision repair', 'response to DNA damage'], mf: ['DNA binding', 'protein binding'], cc: ['nucleus'], diseases: ['Breast cancer', 'Ovarian cancer', 'Colorectal cancer'] },
  { key: 'MMR', name: 'Mismatch repair', genes: ['MLH1', 'MSH2', 'MSH6', 'PMS2', 'MSH3', 'EXO1'],
    text: 'is a component of the DNA mismatch repair system that corrects replication errors',
    bp: ['mismatch repair', 'response to DNA damage'], mf: ['DNA binding', 'ATP binding'], cc: ['nucleus'], diseases: ['Colorectal cancer', 'Endometrial cancer'] },
  { key: 'NHEJ', name: 'Non-homologous end joining', genes: ['XRCC5', 'XRCC6', 'PRKDC', 'LIG4', 'DCLRE1C', 'NHEJ1'],
    text: 'mediates non-homologous end joining of DNA double-strand breaks',
    bp: ['double-strand break repair via nonhomologous end joining', 'response to DNA damage'], mf: ['DNA binding', 'protein binding'], cc: ['nucleus'], diseases: ['Lung cancer', 'Breast cancer'] },
  { key: 'CHK', name: 'DNA damage checkpoint', genes: ['ATM', 'ATR', 'CHEK1', 'CHEK2', 'WEE1', 'TP53', 'MDM2', 'CDKN1A'],
    text: 'acts in the DNA damage checkpoint signalling that arrests the cell cycle after genotoxic stress',
    bp: ['DNA damage checkpoint signaling', 'regulation of cell cycle'], mf: ['kinase activity', 'protein binding', 'ATP binding'], cc: ['nucleus'], diseases: ['Lung cancer', 'Breast cancer', 'Ovarian cancer', 'Colorectal cancer'] },
  { key: 'CC', name: 'Cell cycle', genes: ['CDK1', 'CDK2', 'CDK4', 'CDK6', 'CCND1', 'CCNE1', 'RB1', 'E2F1', 'PLK1', 'AURKA'],
    text: 'regulates progression through the cell division cycle',
    bp: ['regulation of cell cycle', 'cell population proliferation'], mf: ['kinase activity', 'protein binding', 'ATP binding'], cc: ['nucleus', 'cytoplasm'], diseases: ['Breast cancer', 'Lung cancer', 'Glioblastoma'] },
  { key: 'RAS', name: 'RAS-MAPK signaling', genes: ['KRAS', 'NRAS', 'HRAS', 'BRAF', 'RAF1', 'MAP2K1', 'MAPK1', 'NF1', 'EGFR', 'SOS1'],
    text: 'transduces growth factor signals through the RAS-MAPK cascade',
    bp: ['signal transduction', 'cell population proliferation'], mf: ['GTPase activity', 'kinase activity', 'protein binding'], cc: ['plasma membrane', 'cytoplasm'], diseases: ['Lung cancer', 'Colorectal cancer', 'Pancreatic cancer', 'Melanoma'] },
  { key: 'PI3K', name: 'PI3K-AKT-mTOR signaling', genes: ['PIK3CA', 'PTEN', 'AKT1', 'MTOR', 'TSC1', 'TSC2', 'PIK3R1', 'STK11'],
    text: 'controls cell growth and metabolism through PI3K-AKT-mTOR signalling',
    bp: ['signal transduction', 'regulation of cell growth'], mf: ['kinase activity', 'protein binding'], cc: ['cytoplasm', 'plasma membrane'], diseases: ['Breast cancer', 'Endometrial cancer', 'Glioblastoma', 'Lung cancer'] },
  { key: 'SWI', name: 'SWI/SNF chromatin remodeling', genes: ['ARID1A', 'ARID1B', 'SMARCA4', 'SMARCA2', 'SMARCB1', 'EZH2', 'KMT2D', 'KDM6A'],
    text: 'remodels chromatin to regulate gene expression as part of chromatin-modifying complexes',
    bp: ['chromatin remodeling', 'regulation of transcription'], mf: ['DNA binding', 'ATP binding', 'protein binding'], cc: ['nucleus', 'chromosome'], diseases: ['Ovarian cancer', 'Endometrial cancer', 'Lung cancer'] },
  { key: 'FA', name: 'Fanconi anemia pathway', genes: ['FANCA', 'FANCD2', 'FANCC', 'FANCG', 'FANCM'],
    text: 'repairs DNA interstrand crosslinks as part of the Fanconi anemia pathway',
    bp: ['interstrand cross-link repair', 'response to DNA damage'], mf: ['DNA binding', 'protein binding'], cc: ['nucleus', 'chromosome'], diseases: ['Breast cancer', 'Ovarian cancer'] },
  { key: 'APO', name: 'Apoptosis', genes: ['BCL2', 'BCL2L1', 'MCL1', 'BAX', 'BAK1', 'CASP3', 'XIAP'],
    text: 'regulates the intrinsic apoptotic program at the mitochondrial membrane',
    bp: ['apoptotic process', 'regulation of apoptotic process'], mf: ['protein binding'], cc: ['mitochondrion', 'cytoplasm'], diseases: ['Lung cancer', 'Melanoma', 'Glioblastoma'] },
  { key: 'MET', name: 'Cancer metabolism', genes: ['IDH1', 'IDH2', 'MTAP', 'PRMT5', 'SDHB', 'FH'],
    text: 'catalyses reactions of central and one-carbon metabolism that are rewired in tumours',
    bp: ['metabolic process', 'methylation'], mf: ['oxidoreductase activity', 'methyltransferase activity', 'protein binding'], cc: ['mitochondrion', 'cytoplasm'], diseases: ['Glioblastoma', 'Pancreatic cancer', 'Lung cancer'] },
  { key: 'OX', name: 'Oxygen and oxidative stress sensing', genes: ['VHL', 'HIF1A', 'CUL3', 'KEAP1', 'NFE2L2'],
    text: 'senses hypoxia or oxidative stress and controls the matching transcriptional response',
    bp: ['response to oxidative stress', 'response to hypoxia', 'protein ubiquitination'], mf: ['protein binding', 'ubiquitin ligase activity'], cc: ['cytoplasm', 'nucleus'], diseases: ['Lung cancer', 'Melanoma'] },
];

// Module-level compensation: higher weight = more SL pairs between the two modules.
const MODULE_SL: [string, string, number][] = [
  ['HR', 'BER', 0.55], ['HR', 'NHEJ', 0.2], ['FA', 'BER', 0.3], ['MMR', 'BER', 0.25],
  ['CHK', 'CHK', 0.35], ['HR', 'CHK', 0.18], ['CHK', 'CC', 0.15], ['RAS', 'CC', 0.12],
  ['RAS', 'PI3K', 0.08], ['SWI', 'SWI', 0.25], ['SWI', 'CHK', 0.08], ['APO', 'APO', 0.25],
  ['MET', 'MET', 0.15], ['OX', 'MET', 0.12], ['PI3K', 'CHK', 0.05], ['HR', 'HR', 0.04],
];

const CURATED: [string, string][] = [
  ['BRCA1', 'PARP1'], ['BRCA2', 'PARP1'], ['PALB2', 'PARP1'], ['ARID1A', 'ARID1B'], ['SMARCA4', 'SMARCA2'],
  ['MTAP', 'PRMT5'], ['BCL2L1', 'MCL1'], ['TP53', 'WEE1'], ['ATM', 'ATR'], ['KRAS', 'CDK4'], ['MSH2', 'POLB'],
  ['ARID1A', 'ATR'], ['PTEN', 'CHEK1'], ['VHL', 'CDK6'], ['ARID1A', 'EZH2'], ['RB1', 'AURKA'], ['CCNE1', 'PLK1'],
];

const DRUGS: [string, string[]][] = [
  ['Olaparib', ['PARP1', 'PARP2']], ['Talazoparib', ['PARP1', 'PARP2']], ['Ceralasertib', ['ATR']], ['Adavosertib', ['WEE1']],
  ['Palbociclib', ['CDK4', 'CDK6']], ['Sotorasib', ['KRAS']], ['Alpelisib', ['PIK3CA']], ['Venetoclax', ['BCL2']],
  ['Tazemetostat', ['EZH2']], ['Everolimus', ['MTOR']], ['Prexasertib', ['CHEK1', 'CHEK2']], ['Trametinib', ['MAP2K1']],
];

// Generic "hub" annotations that connect many unrelated genes: these create
// biologically uninformative explanation paths, which is what process 3 lets the
// biologist prune.
const HUB_PATHWAYS = ['Pathways in cancer', 'Metabolic pathways'];

function slug(s: string) {
  return s.replace(/[^A-Za-z0-9]+/g, '_');
}

export function generate(seed = 7) {
  const rnd = mulberry32(seed);
  const nodes: KGNode[] = [];
  const edges: KGEdge[] = [];
  const seenEdge = new Set<string>();
  const addNode = (id: string, name: string, type: KGNode['type']) => {
    if (!nodes.find((n) => n.id === id)) nodes.push({ id, name, type });
  };
  const addEdge = (source: string, target: string, relation: string) => {
    const id = `${relation}|${source}|${target}`;
    const rid = `${relation}|${target}|${source}`;
    if (seenEdge.has(id) || seenEdge.has(rid) || source === target) return;
    seenEdge.add(id);
    edges.push({ id, source, target, relation });
  };

  const geneModule: Record<string, Module> = {};
  for (const m of MODULES) for (const g of m.genes) geneModule[g] = m;
  const genes = Object.keys(geneModule);

  for (const g of genes) addNode(g, g, 'Gene');
  for (const m of MODULES) addNode(`PW:${m.key}`, m.name, 'Pathway');
  for (const h of HUB_PATHWAYS) addNode(`PW:${slug(h)}`, h, 'Pathway');

  // Gene annotations
  for (const m of MODULES) {
    for (const g of m.genes) {
      addEdge(g, `PW:${m.key}`, 'participates_in');
      for (const bp of m.bp) if (rnd() < 0.85) { addNode(`BP:${slug(bp)}`, bp, 'BiologicalProcess'); addEdge(g, `BP:${slug(bp)}`, 'involved_in'); }
      for (const mf of m.mf) if (rnd() < 0.75) { addNode(`MF:${slug(mf)}`, mf, 'MolecularFunction'); addEdge(g, `MF:${slug(mf)}`, 'has_function'); }
      for (const cc of m.cc) if (rnd() < 0.9) { addNode(`CC:${slug(cc)}`, cc, 'CellularComponent'); addEdge(g, `CC:${slug(cc)}`, 'located_in'); }
      // hub pathways: cancer-related pathways attach broadly
      if (rnd() < 0.45) addEdge(g, `PW:${slug(HUB_PATHWAYS[0])}`, 'participates_in');
      if (['MET', 'OX', 'PI3K'].includes(m.key) ? rnd() < 0.7 : rnd() < 0.15) addEdge(g, `PW:${slug(HUB_PATHWAYS[1])}`, 'participates_in');
      // occasional cross-module annotation noise
      if (rnd() < 0.2) {
        const other = MODULES[Math.floor(rnd() * MODULES.length)];
        addEdge(g, `PW:${other.key}`, 'participates_in');
      }
    }
    // protein-protein interactions: dense within module, sparse across
    for (let i = 0; i < m.genes.length; i++)
      for (let j = i + 1; j < m.genes.length; j++) if (rnd() < 0.35) addEdge(m.genes[i], m.genes[j], 'interacts_with');
  }
  for (let k = 0; k < 60; k++) {
    const a = genes[Math.floor(rnd() * genes.length)];
    const b = genes[Math.floor(rnd() * genes.length)];
    addEdge(a, b, 'interacts_with');
  }
  for (const [drug, targets] of DRUGS) {
    addNode(`DR:${drug}`, drug, 'Drug');
    for (const t of targets) addEdge(`DR:${drug}`, t, 'targets');
  }

  // Diseases
  const diseases = Array.from(new Set(MODULES.flatMap((m) => m.diseases))).sort();
  const geneDiseases: Record<string, string[]> = {};
  for (const g of genes) {
    const m = geneModule[g];
    const ds = m.diseases.filter(() => rnd() < 0.7);
    if (ds.length === 0) ds.push(m.diseases[0]);
    if (rnd() < 0.2) ds.push(diseases[Math.floor(rnd() * diseases.length)]);
    geneDiseases[g] = Array.from(new Set(ds)).sort();
  }

  // SL pairs
  const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const pairSet = new Map<string, SLPair>();
  const pickDisease = (a: string, b: string) => {
    const shared = geneDiseases[a].filter((d) => geneDiseases[b].includes(d));
    const pool = shared.length ? shared : [...geneDiseases[a], ...geneDiseases[b]];
    return pool[Math.floor(rnd() * pool.length)];
  };
  const addPair = (a: string, b: string) => {
    if (a === b) return;
    const k = pairKey(a, b);
    if (!pairSet.has(k)) pairSet.set(k, { a: k.split('|')[0], b: k.split('|')[1], disease: pickDisease(a, b) });
  };
  for (const [a, b] of CURATED) addPair(a, b);
  const byKey = Object.fromEntries(MODULES.map((m) => [m.key, m]));
  for (const [ma, mb, w] of MODULE_SL) {
    for (const a of byKey[ma].genes) for (const b of byKey[mb].genes) if (a !== b && rnd() < w * 0.75) addPair(a, b);
  }
  for (let k = 0; k < 20; k++) addPair(genes[Math.floor(rnd() * genes.length)], genes[Math.floor(rnd() * genes.length)]);
  const pairs = Array.from(pairSet.values());

  // Sequences: module-biased nucleotide composition so k-mers carry weak signal.
  const sequences: Record<string, string> = {};
  MODULES.forEach((m, mi) => {
    const bias = [0.25, 0.25, 0.25, 0.25].map((p, i) => p + 0.06 * Math.sin(mi * 1.7 + i * 2.1));
    const total = bias.reduce((s, x) => s + x, 0);
    const cum = bias.map((_, i) => bias.slice(0, i + 1).reduce((s, x) => s + x, 0) / total);
    for (const g of m.genes) {
      const len = 400 + Math.floor(rnd() * 500);
      let s = 'ATG';
      for (let i = 3; i < len; i++) {
        const r = rnd();
        s += 'ACGT'[cum.findIndex((c) => r <= c)] ?? 'T';
      }
      sequences[g] = s;
    }
  });

  // Descriptions
  const descriptions: Record<string, string> = {};
  const nodeName = (id: string) => nodes.find((n) => n.id === id)!.name;
  for (const g of genes) {
    const m = geneModule[g];
    const ann = edges.filter((e) => e.source === g);
    const loc = ann.filter((e) => e.relation === 'located_in').map((e) => nodeName(e.target));
    const fn = ann.filter((e) => e.relation === 'has_function').map((e) => nodeName(e.target));
    const drugs = edges.filter((e) => e.relation === 'targets' && e.target === g).map((e) => nodeName(e.source));
    let d = `${g} encodes a protein that ${m.text}.`;
    if (fn.length) d += ` Its molecular functions include ${fn.join(' and ')}.`;
    if (loc.length) d += ` The protein localises to the ${loc.join(' and ')}.`;
    d += ` Alterations of ${g} are reported in ${geneDiseases[g].join(', ').toLowerCase()}.`;
    if (drugs.length) d += ` It is targeted by ${drugs.join(' and ')}.`;
    descriptions[g] = d;
  }

  const sl: SLGraph = { genes, diseases, geneDiseases, pairs };
  const kg: KG = { nodes, edges };
  return { sl, kg, sequences, descriptions };
}

if (process.argv[1] && process.argv[1].endsWith('generate.ts')) {
  const out = generate();
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'sl_graph.json'), JSON.stringify(out.sl, null, 1));
  fs.writeFileSync(path.join(OUT, 'protein_kg.json'), JSON.stringify(out.kg, null, 1));
  fs.writeFileSync(path.join(OUT, 'gene_sequences.json'), JSON.stringify(out.sequences, null, 1));
  fs.writeFileSync(path.join(OUT, 'gene_descriptions.json'), JSON.stringify(out.descriptions, null, 1));
  console.log(`genes=${out.sl.genes.length} slPairs=${out.sl.pairs.length} kgNodes=${out.kg.nodes.length} kgEdges=${out.kg.edges.length}`);
}
