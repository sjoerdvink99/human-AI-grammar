// Illustrative demo dataset: inputs of process 1.
//   sl_graph_1          known synthetic-lethal gene pairs
//   protein_kg_1        genes, pathways, biological processes, diseases, drugs and their relations
//   gene_sequences_1*   protein sequences (SYNTHETIC: deterministic pseudo-sequences, not real UniProt data)
//   gene_descriptions_1* short function summaries
// The gene facts are simplified for demonstration and are not a curated biomedical resource.

import type { KGEdge, KGNode } from "../../shared/types.ts";

type GeneRow = [symbol: string, pathways: string[], processes: string[], diseases: string[], description: string];

export const PATHWAYS: Record<string, string> = {
  HR: "Homologous recombination",
  BER: "Base excision repair",
  MMR: "Mismatch repair",
  NHEJ: "Non-homologous end joining",
  FA: "Fanconi anemia pathway",
  G1S: "G1/S transition",
  G2M: "G2/M checkpoint",
  SWISNF: "SWI/SNF chromatin remodeling",
  PRC2: "Polycomb repression (PRC2)",
  RAS: "RAS–MAPK signaling",
  PI3K: "PI3K–AKT signaling",
  P53: "p53 signaling",
  METH: "Methionine salvage",
  MITO: "Mitotic progression",
  HYPOX: "Hypoxia response",
  MTDNA: "Mitochondrial DNA maintenance",
};

export const PROCESSES: Record<string, string> = {
  DSB: "Double-strand break repair",
  FORK: "Replication fork protection",
  SSB: "Single-strand break repair",
  CHROM: "Chromatin organization",
  SPINDLE: "Mitotic spindle assembly",
  TRANSC: "Transcription regulation",
  APOP: "Apoptosis",
  PROLIF: "Cell proliferation",
  METAB: "Cellular metabolism",
  MISMATCH: "DNA mismatch correction",
};

export const DISEASES: Record<string, string> = {
  BRCA: "Breast cancer",
  OV: "Ovarian cancer",
  PRAD: "Prostate cancer",
  CRC: "Colorectal cancer",
  LUAD: "Lung adenocarcinoma",
  PAAD: "Pancreatic cancer",
  UCEC: "Endometrial cancer",
  GBM: "Glioblastoma",
  KIRC: "Renal clear-cell carcinoma",
};

// [drug, target genes]
export const DRUGS: [string, string[]][] = [
  ["Olaparib", ["PARP1"]],
  ["Niraparib", ["PARP1"]],
  ["Ceralasertib", ["ATR"]],
  ["Adavosertib", ["WEE1"]],
  ["Prexasertib", ["CHEK1"]],
  ["Palbociclib", ["CDK4", "CDK6"]],
  ["Tazemetostat", ["EZH2"]],
  ["Novobiocin", ["POLQ"]],
  ["Volasertib", ["PLK1"]],
  ["Alisertib", ["AURKA"]],
  ["Lunresertib", ["PKMYT1"]],
  ["Pemrametostat", ["PRMT5"]],
  ["Alpelisib", ["PIK3CA"]],
];

export const GENES: GeneRow[] = [
  ["BRCA1", ["HR", "FA"], ["DSB", "FORK"], ["BRCA", "OV"], "E3 ubiquitin ligase and scaffold that promotes DNA end resection and homologous recombination repair of double-strand breaks; germline loss predisposes to breast and ovarian cancer."],
  ["BRCA2", ["HR", "FA"], ["DSB", "FORK"], ["BRCA", "OV", "PRAD", "PAAD"], "Mediator that loads RAD51 onto single-stranded DNA during homologous recombination and protects stalled replication forks; tumor suppressor in breast, ovarian, prostate and pancreatic cancer."],
  ["PALB2", ["HR", "FA"], ["DSB"], ["BRCA", "PAAD"], "Partner and localizer of BRCA2 that bridges BRCA1 and BRCA2 to enable homologous recombination."],
  ["BARD1", ["HR"], ["DSB"], ["BRCA"], "Heterodimeric partner of BRCA1 that stabilizes its ubiquitin ligase activity during DNA repair."],
  ["RAD51", ["HR"], ["DSB", "FORK"], ["BRCA"], "Recombinase that forms nucleoprotein filaments for homology search and strand invasion in homologous recombination."],
  ["RAD51C", ["HR", "FA"], ["DSB"], ["OV", "BRCA"], "RAD51 paralog that supports RAD51 filament formation; mutated in hereditary ovarian cancer."],
  ["RAD52", ["HR"], ["DSB"], [], "Single-strand annealing protein that provides a backup recombination route when BRCA-dependent repair fails."],
  ["PARP1", ["BER"], ["SSB", "DSB"], ["BRCA", "OV", "PRAD"], "Poly(ADP-ribose) polymerase that senses single-strand breaks and recruits base excision repair factors; target of PARP inhibitors."],
  ["POLQ", ["NHEJ"], ["DSB"], ["BRCA", "OV"], "DNA polymerase theta that performs microhomology-mediated end joining, an error-prone backup to homologous recombination."],
  ["XRCC1", ["BER"], ["SSB"], [], "Scaffold protein for single-strand break and base excision repair, partnering with PARP1 and DNA ligase III."],
  ["POLB", ["BER"], ["SSB"], ["CRC"], "DNA polymerase beta that fills gaps during base excision repair."],
  ["ATM", ["HR", "P53", "G2M"], ["DSB", "APOP"], ["BRCA", "PRAD", "LUAD", "PAAD"], "Kinase activated by double-strand breaks that phosphorylates CHEK2 and p53 to trigger checkpoints and repair."],
  ["ATR", ["G2M", "HR"], ["FORK"], ["CRC"], "Kinase activated by replication stress and single-stranded DNA that activates CHEK1 to stabilize forks and arrest the cell cycle."],
  ["CHEK1", ["G2M"], ["FORK", "PROLIF"], ["OV"], "Checkpoint kinase downstream of ATR that halts the cell cycle in response to replication stress."],
  ["CHEK2", ["P53", "G2M"], ["APOP"], ["BRCA", "PRAD"], "Checkpoint kinase downstream of ATM that stabilizes p53 after DNA damage."],
  ["WEE1", ["G2M"], ["PROLIF"], ["OV", "GBM"], "Kinase that inhibits CDK1 to enforce the G2/M checkpoint; essential when the G1 checkpoint is lost."],
  ["PKMYT1", ["G2M"], ["PROLIF"], ["OV", "BRCA"], "Membrane-associated kinase that inhibits CDK1, cooperating with WEE1 at the G2/M transition."],
  ["TP53", ["P53", "G1S"], ["APOP", "TRANSC"], ["BRCA", "OV", "CRC", "LUAD", "PAAD", "GBM", "UCEC"], "Transcription factor and master tumor suppressor that enforces the G1 checkpoint and apoptosis after DNA damage."],
  ["MDM2", ["P53"], ["APOP"], ["GBM"], "E3 ligase that ubiquitinates p53 for degradation; amplified in some tumors."],
  ["CDKN2A", ["G1S", "P53"], ["PROLIF"], ["GBM", "PAAD", "LUAD"], "Locus encoding p16INK4a and p14ARF, inhibitors of CDK4/6 and MDM2; frequently deleted together with MTAP."],
  ["RB1", ["G1S"], ["PROLIF", "TRANSC"], ["GBM", "LUAD"], "Retinoblastoma protein that represses E2F-driven transcription to restrain G1/S progression."],
  ["CDK4", ["G1S"], ["PROLIF"], ["BRCA", "GBM"], "Cyclin D–dependent kinase that phosphorylates RB1 to drive G1/S transition."],
  ["CDK6", ["G1S"], ["PROLIF"], ["BRCA"], "Cyclin D–dependent kinase paralogous to CDK4."],
  ["CCNE1", ["G1S"], ["PROLIF"], ["OV", "UCEC"], "Cyclin E1 that activates CDK2; amplification causes replication stress."],
  ["CDK1", ["G2M", "MITO"], ["PROLIF", "SPINDLE"], [], "Cyclin B–dependent kinase that triggers mitotic entry."],
  ["AURKA", ["MITO"], ["SPINDLE"], ["BRCA", "CRC"], "Aurora A kinase controlling centrosome maturation and spindle assembly."],
  ["PLK1", ["MITO", "G2M"], ["SPINDLE"], ["LUAD", "CRC"], "Polo-like kinase 1 that coordinates mitotic entry, spindle assembly and cytokinesis."],
  ["MYC", ["G1S"], ["TRANSC", "PROLIF"], ["BRCA", "CRC", "LUAD"], "Oncogenic transcription factor that drives growth and proliferation and causes replication stress when overexpressed."],
  ["KRAS", ["RAS"], ["PROLIF"], ["LUAD", "PAAD", "CRC"], "Small GTPase transmitting growth-factor signals through MAPK; frequently activated by mutation."],
  ["STK33", ["RAS"], ["PROLIF"], ["LUAD"], "Serine/threonine kinase reported to support viability of KRAS-dependent cells."],
  ["PTEN", ["PI3K"], ["PROLIF", "DSB"], ["GBM", "PRAD", "UCEC"], "Lipid phosphatase that antagonizes PI3K signaling and contributes to genome stability."],
  ["PIK3CA", ["PI3K"], ["PROLIF", "METAB"], ["BRCA", "UCEC", "CRC"], "Catalytic subunit of PI3K driving AKT signaling; commonly mutated oncogene."],
  ["ARID1A", ["SWISNF"], ["CHROM"], ["OV", "UCEC", "CRC"], "DNA-binding subunit of the SWI/SNF chromatin remodeling complex; tumor suppressor in ovarian clear-cell and endometrial cancer."],
  ["ARID1B", ["SWISNF"], ["CHROM"], [], "Paralog of ARID1A within SWI/SNF; becomes essential when ARID1A is lost."],
  ["SMARCA4", ["SWISNF"], ["CHROM"], ["LUAD"], "ATPase subunit (BRG1) of SWI/SNF chromatin remodeling."],
  ["SMARCA2", ["SWISNF"], ["CHROM"], [], "ATPase subunit (BRM) of SWI/SNF, paralog of SMARCA4."],
  ["EZH2", ["PRC2"], ["CHROM", "TRANSC"], ["PRAD", "BRCA"], "Methyltransferase of Polycomb repressive complex 2 that silences genes via H3K27 methylation; antagonizes SWI/SNF."],
  ["MLH1", ["MMR"], ["MISMATCH"], ["CRC", "UCEC"], "Mismatch repair protein; loss causes microsatellite instability in colorectal and endometrial cancer."],
  ["MSH2", ["MMR"], ["MISMATCH"], ["CRC", "UCEC"], "Mismatch recognition protein forming MutS complexes; mutated in Lynch syndrome."],
  ["POLG", ["MTDNA"], ["METAB"], [], "Mitochondrial DNA polymerase gamma responsible for mtDNA replication and repair."],
  ["MTAP", ["METH"], ["METAB"], ["GBM", "PAAD"], "Methylthioadenosine phosphorylase in methionine salvage; co-deleted with CDKN2A, causing MTA accumulation."],
  ["PRMT5", ["METH"], ["TRANSC"], ["GBM"], "Arginine methyltransferase partially inhibited by MTA; becomes a vulnerability in MTAP-deleted tumors."],
  ["VHL", ["HYPOX"], ["METAB"], ["KIRC"], "E3 ligase substrate receptor that degrades HIF-alpha; lost in clear-cell renal carcinoma."],
  ["FANCD2", ["FA"], ["FORK", "DSB"], ["OV"], "Fanconi anemia protein monoubiquitinated during interstrand crosslink repair and fork protection."],
];

// sl_graph_1: known SL pairs (illustrative, inspired by commonly cited examples)
export const SL_PAIRS: [string, string][] = [
  ["BRCA1", "PARP1"], ["BRCA2", "PARP1"], ["PALB2", "PARP1"], ["RAD51C", "PARP1"], ["ATM", "PARP1"],
  ["BRCA1", "POLQ"], ["BRCA2", "POLQ"], ["BRCA1", "RAD52"], ["BRCA2", "RAD52"], ["PALB2", "RAD52"],
  ["ATM", "ATR"], ["ATM", "CHEK1"], ["TP53", "WEE1"], ["TP53", "CHEK1"], ["TP53", "PKMYT1"],
  ["CCNE1", "PKMYT1"], ["CCNE1", "WEE1"], ["KRAS", "STK33"], ["KRAS", "PLK1"], ["MYC", "CDK1"],
  ["MYC", "AURKA"], ["RB1", "AURKA"], ["ARID1A", "ARID1B"], ["ARID1A", "EZH2"], ["ARID1A", "ATR"],
  ["SMARCA4", "SMARCA2"], ["SMARCA4", "EZH2"], ["PTEN", "PARP1"], ["MLH1", "POLB"], ["MSH2", "POLG"],
  ["MTAP", "PRMT5"], ["BRCA1", "ATR"], ["FANCD2", "ATR"], ["BRCA2", "XRCC1"], ["CDKN2A", "CDK4"],
  ["VHL", "CDK6"], ["XRCC1", "BRCA1"], ["RAD51", "PARP1"], ["CHEK2", "PARP1"], ["MYC", "CHEK1"],
];

// Protein–protein interactions in the protein KG ("interacts")
export const PPI: [string, string][] = [
  ["BRCA1", "BARD1"], ["BRCA1", "PALB2"], ["PALB2", "BRCA2"], ["BRCA2", "RAD51"], ["RAD51", "RAD51C"],
  ["ATM", "CHEK2"], ["ATR", "CHEK1"], ["CHEK1", "WEE1"], ["WEE1", "CDK1"], ["PKMYT1", "CDK1"],
  ["TP53", "MDM2"], ["ATM", "TP53"], ["CHEK2", "TP53"], ["CDKN2A", "MDM2"], ["CDKN2A", "CDK4"],
  ["CDK4", "RB1"], ["CDK6", "RB1"], ["CCNE1", "RB1"], ["AURKA", "PLK1"], ["PLK1", "CDK1"],
  ["MYC", "AURKA"], ["KRAS", "PIK3CA"], ["PTEN", "PIK3CA"], ["PARP1", "XRCC1"], ["XRCC1", "POLB"],
  ["ARID1A", "SMARCA4"], ["ARID1B", "SMARCA2"], ["SMARCA4", "ARID1B"], ["MLH1", "MSH2"],
  ["MTAP", "PRMT5"], ["FANCD2", "BRCA2"], ["FANCD2", "BRCA1"], ["POLQ", "PARP1"], ["ATM", "BRCA1"],
];

// --- gene_sequences_1* (synthetic) -----------------------------------------------------------
const AMINO = "ACDEFGHIKLMNPQRSTVWY";

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic pseudo-sequence; composition is biased by the gene's first pathway so features carry some signal. */
function syntheticSequence(symbol: string, pathway: string): string {
  const rnd = seededRandom(hashString(symbol));
  const bias = seededRandom(hashString(pathway));
  const weights = Array.from(AMINO, () => 0.5 + bias() * 1.5);
  const total = weights.reduce((a, b) => a + b, 0);
  const length = 250 + Math.floor(rnd() * 900);
  let seq = "M";
  for (let i = 1; i < length; i++) {
    let r = rnd() * total;
    let k = 0;
    while (r > weights[k] && k < AMINO.length - 1) r -= weights[k++];
    seq += AMINO[k];
  }
  return seq;
}

export interface RawInputs {
  slGraph: { nodes: KGNode[]; edges: KGEdge[] };
  proteinKg: { nodes: KGNode[]; edges: KGEdge[] };
  geneSequences: { gene: string; sequence: string }[];
  geneDescriptions: { gene: string; description: string }[];
}

export function loadRawInputs(): RawInputs {
  const geneNodes: KGNode[] = GENES.map(([g]) => ({ id: g, type: "gene", label: g }));
  const slGraph = {
    nodes: geneNodes,
    edges: SL_PAIRS.map(([a, b]) => ({ source: a, target: b, relation: "SL", weight: 1 })),
  };

  const nodes: KGNode[] = [...geneNodes];
  const edges: KGEdge[] = [];
  for (const [k, label] of Object.entries(PATHWAYS)) nodes.push({ id: `pw:${k}`, type: "pathway", label });
  for (const [k, label] of Object.entries(PROCESSES)) nodes.push({ id: `bp:${k}`, type: "process", label });
  for (const [k, label] of Object.entries(DISEASES)) nodes.push({ id: `dis:${k}`, type: "disease", label });
  for (const [d] of DRUGS) nodes.push({ id: `drug:${d}`, type: "drug", label: d });

  for (const [g, pws, bps, dis] of GENES) {
    for (const p of pws) edges.push({ source: g, target: `pw:${p}`, relation: "in_pathway", weight: 1 });
    for (const p of bps) edges.push({ source: g, target: `bp:${p}`, relation: "participates_in", weight: 1 });
    for (const d of dis) edges.push({ source: g, target: `dis:${d}`, relation: "associated_with", weight: 1 });
  }
  for (const [d, targets] of DRUGS) for (const t of targets) edges.push({ source: `drug:${d}`, target: t, relation: "targets", weight: 1 });
  for (const [a, b] of PPI) edges.push({ source: a, target: b, relation: "interacts", weight: 1 });

  return {
    slGraph,
    proteinKg: { nodes, edges },
    geneSequences: GENES.map(([g, pws]) => ({ gene: g, sequence: syntheticSequence(g, pws[0] ?? "none") })),
    geneDescriptions: GENES.map(([g, , , , d]) => ({ gene: g, description: d })),
  };
}

export { hashString };
