// MSK — a small text DSL for symbolic music (the "formal" medium of
// music_patterns, matched_pattern, symbolic_sketch and the full music score).
//
//   @name lofi_chill
//   @tags lofi chill relaxed
//   @tempo 78
//   @key C
//   @mode major
//   @meter 4/4
//   track keys wave=triangle vel=0.6: [C4,E4,G4]:4 | r:2 A3:2 |
//   track drums wave=drums: k:1 h:0.5 h:0.5 s:1 h:1 |
//
// Tokens: PITCH:DUR, [P1,P2,...]:DUR (chord), r:DUR (rest),
// k/s/h:DUR (kick, snare, hat; drum tracks). DUR is in beats. "|" is a bar
// line and only helps readability.

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLATS = { Db: 'C#', Eb: 'D#', Gb: 'F#', Ab: 'G#', Bb: 'A#', Cb: 'B', Fb: 'E', 'E#': 'F', 'B#': 'C' };
export const WAVES = ['sine', 'triangle', 'square', 'sawtooth', 'drums'];
export const DRUMS = ['k', 's', 'h'];

export function pitchClass(name) {
  const n = FLATS[name] || name;
  const i = NOTE_NAMES.indexOf(n);
  if (i < 0) throw new Error(`Unknown key/pitch class "${name}"`);
  return i;
}

export function noteToMidi(tok) {
  const m = /^([A-G](?:#|b)?)(-?\d)$/.exec(tok);
  if (!m) throw new Error(`Bad pitch "${tok}"`);
  return pitchClass(m[1]) + 12 * (parseInt(m[2], 10) + 1);
}

export function midiToNote(midi) {
  return NOTE_NAMES[((midi % 12) + 12) % 12] + (Math.floor(midi / 12) - 1);
}

export function parseMsk(src) {
  const meta = { name: 'untitled', tags: [], tempo: 100, key: 'C', mode: 'major', meter: '4/4' };
  const tracks = [];
  const lines = String(src).split(/\r?\n/);
  lines.forEach((raw, ln) => {
    const line = raw.replace(/(^|\s)#.*$/, '').trim(); // comments start with "#" after whitespace (sharps like F#4 are not comments)
    if (!line) return;
    const fail = (msg) => { throw new Error(`MSK line ${ln + 1}: ${msg}`); };
    if (line.startsWith('@')) {
      const [k, ...rest] = line.slice(1).split(/\s+/);
      const v = rest.join(' ');
      if (k === 'tags') meta.tags = rest;
      else if (k === 'tempo') {
        meta.tempo = Number(v);
        if (!(meta.tempo >= 30 && meta.tempo <= 260)) fail('tempo must be 30–260');
      } else if (k === 'key') { pitchClass(v); meta.key = FLATS[v] || v; }
      else if (k === 'mode') {
        if (!['major', 'minor'].includes(v)) fail('mode must be major or minor');
        meta.mode = v;
      } else if (k === 'meter') {
        if (!/^\d+\/\d+$/.test(v)) fail('meter must look like 4/4');
        meta.meter = v;
      } else meta[k] = v;
      return;
    }
    const tm = /^track\s+([a-z0-9_]+)((?:\s+[a-z]+=[^\s:]+)*)\s*:(.*)$/i.exec(line);
    if (!tm) fail(`expected "@field value" or "track name ...: notes"`);
    const track = { name: tm[1].toLowerCase(), wave: 'triangle', vel: 0.7, events: [] };
    for (const opt of tm[2].trim().split(/\s+/).filter(Boolean)) {
      const [k, v] = opt.split('=');
      if (k === 'wave') {
        if (!WAVES.includes(v)) fail(`unknown wave "${v}"`);
        track.wave = v;
      } else if (k === 'vel') track.vel = Math.max(0, Math.min(1, Number(v)));
    }
    let t = 0;
    for (const tok of tm[3].split(/\s+/).filter((x) => x && x !== '|')) {
      const em = /^(\[[^\]]+\]|[A-Ga-z#0-9-]+):(\d*\.?\d+)$/.exec(tok);
      if (!em) fail(`bad token "${tok}"`);
      const dur = Number(em[2]);
      if (!(dur > 0 && dur <= 64)) fail(`bad duration in "${tok}"`);
      const head = em[1];
      const ev = { start: t, dur, pitches: [], drum: null };
      if (head === 'r') { /* rest */ }
      else if (DRUMS.includes(head)) ev.drum = head;
      else if (head.startsWith('[')) ev.pitches = head.slice(1, -1).split(',').map((p) => noteToMidi(p.trim()));
      else ev.pitches = [noteToMidi(head)];
      if (head !== 'r') track.events.push(ev);
      t += dur;
    }
    track.length = t;
    tracks.push(track);
  });
  if (!tracks.length) throw new Error('MSK: no tracks');
  return { meta, tracks };
}

export function beatsPerBar(meta) {
  const [n, d] = meta.meter.split('/').map(Number);
  return (n * 4) / d;
}

export function totalBeats(score) {
  return Math.max(...score.tracks.map((t) => t.length ?? trackEnd(t)));
}

function trackEnd(t) {
  return t.events.reduce((m, e) => Math.max(m, e.start + e.dur), 0);
}

const fmt = (x) => String(Math.round(x * 1000) / 1000);

export function serializeMsk(score) {
  const { meta } = score;
  const out = [
    `@name ${meta.name}`,
    meta.tags?.length ? `@tags ${meta.tags.join(' ')}` : null,
    `@tempo ${Math.round(meta.tempo)}`,
    `@key ${meta.key}`,
    `@mode ${meta.mode}`,
    `@meter ${meta.meter}`,
  ].filter(Boolean);
  const bpb = beatsPerBar(meta);
  for (const tr of score.tracks) {
    const toks = [];
    let t = 0;
    let nextBar = bpb;
    const evs = [...tr.events].sort((a, b) => a.start - b.start);
    const push = (tok, dur) => {
      toks.push(`${tok}:${fmt(dur)}`);
      t += dur;
      while (t >= nextBar - 1e-9) { toks.push('|'); nextBar += bpb; }
    };
    for (const e of evs) {
      if (e.start > t + 1e-9) push('r', e.start - t);
      if (e.start < t - 1e-9) continue; // overlapping events are dropped (monophonic timeline per track)
      const head = e.drum ? e.drum
        : e.pitches.length === 1 ? midiToNote(e.pitches[0])
        : `[${e.pitches.map(midiToNote).join(',')}]`;
      push(head, e.dur);
    }
    const len = tr.length ?? t;
    if (len > t + 1e-9) push('r', len - t);
    out.push(`track ${tr.name} wave=${tr.wave} vel=${fmt(tr.vel)}: ${toks.join(' ')}`.trim());
  }
  return out.join('\n') + '\n';
}

// ---------------------------------------------------------------------------
// tool_1 modify: apply refinement_rules to matched_pattern → symbolic_sketch.

const MAJOR_TO_MINOR = { 4: 3, 9: 8, 11: 10 }; // scale degrees 3, 6, 7 lowered
const MINOR_TO_MAJOR = { 3: 4, 8: 9, 10: 11 };

export function applyRules(patternSrc, rules) {
  const score = parseMsk(patternSrc);
  const { meta } = score;

  if (rules.drop_tracks?.length) {
    const keep = score.tracks.filter((t) => !rules.drop_tracks.includes(t.name));
    if (keep.length) score.tracks = keep;
  }

  // mode change relative to the current tonic
  if (rules.mode && rules.mode !== meta.mode) {
    const tonic = pitchClass(meta.key);
    const map = rules.mode === 'minor' ? MAJOR_TO_MINOR : MINOR_TO_MAJOR;
    for (const tr of score.tracks) for (const e of tr.events) {
      e.pitches = e.pitches.map((p) => {
        const deg = (((p - tonic) % 12) + 12) % 12;
        return deg in map ? p + (map[deg] - deg) : p;
      });
    }
    meta.mode = rules.mode;
  }

  const semis = Math.round(rules.transpose_semitones || 0);
  if (semis) {
    for (const tr of score.tracks) for (const e of tr.events) e.pitches = e.pitches.map((p) => p + semis);
    meta.key = NOTE_NAMES[(((pitchClass(meta.key) + semis) % 12) + 12) % 12];
  }

  if (rules.tempo_bpm) meta.tempo = Math.max(30, Math.min(260, rules.tempo_bpm));

  for (const tr of score.tracks) {
    const inst = rules.instruments?.[tr.name];
    if (inst && WAVES.includes(inst) && (inst === 'drums') === (tr.wave === 'drums')) tr.wave = inst;
    if (rules.velocity_scale) tr.vel = Math.max(0.05, Math.min(1, tr.vel * rules.velocity_scale));
  }

  if (rules.density === 'sparser') {
    for (const tr of score.tracks) {
      if (tr.wave === 'drums') {
        tr.events = tr.events.filter((e) => e.drum !== 'h' || Number.isInteger(e.start));
      } else if (tr.events.length > 4) {
        const kept = [];
        tr.events.forEach((e, i) => {
          if (i % 2 === 0 || Number.isInteger(e.start / beatsPerBar(meta))) kept.push(e);
          else if (kept.length) kept[kept.length - 1].dur = e.start + e.dur - kept[kept.length - 1].start;
        });
        tr.events = kept;
      }
    }
  } else if (rules.density === 'denser') {
    for (const tr of score.tracks) {
      const out = [];
      for (const e of tr.events) {
        if (e.dur >= 1 && (tr.wave !== 'drums' || e.drum === 'h')) {
          out.push({ ...e, dur: e.dur / 2 }, { ...e, start: e.start + e.dur / 2, dur: e.dur / 2 });
        } else out.push(e);
      }
      tr.events = out;
    }
  }

  const repeat = Math.max(1, Math.min(8, Math.round(rules.repeat || 1)));
  if (repeat > 1) {
    const len = totalBeats(score);
    for (const tr of score.tracks) {
      const base = tr.events;
      tr.events = [];
      for (let r = 0; r < repeat; r++) for (const e of base) tr.events.push({ ...e, start: e.start + r * len });
      tr.length = len * repeat;
    }
  }

  // keep pitches in a sane MIDI range
  for (const tr of score.tracks) for (const e of tr.events) {
    e.pitches = e.pitches.map((p) => { while (p > 96) p -= 12; while (p < 24) p += 12; return p; });
  }
  meta.name = `${meta.name}_sketch`;
  return serializeMsk(score);
}
