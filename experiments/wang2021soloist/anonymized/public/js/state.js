// Application state, named after the design's identifiers.
export const state = {
  project: null,        // server record holding r1–r4 file names, r5*, r6*, r7*
  practiceView: null,   // r8  composed practice view {duration, files, player}
  segments: [],         // r5* current version (r5_1 or edited r5_2)
  segmentsSaved: [],    // last saved r5 (to revert)
  notes: [],            // r7*
  region: null,         // r9  brushed passage {t0,t1,midiLo,midiHi}
  matches: null,        // r10* {query, matches}
  selectedSegId: null,  // segment highlighted in the timeline
  practice: {
    segment: null,      // r12
    refNotes: [],       // r13*
    take: null,         // r15/r16/r17/r18
    evaluation: null,   // r19 {score, toleranceCents}
    deviations: [],     // r20*
    feedback: null,     // r21
    labels: [],         // r22*
  },
  view: { t0: 0, span: 12, lo: 50, hi: 80, follow: true },
};

const listeners = new Set();
export const onChange = (fn) => listeners.add(fn);
export const changed = (what) => listeners.forEach((fn) => fn(what));
