// @ts-check
// music_patterns_1: a collection of symbolic music patterns (formal medium: a small JSON DSL).
//
// DSL
//   chords:  one roman numeral per bar of a 4-bar phrase, relative to the tonic ("7" = dominant/minor seventh, "M7" = major seventh)
//            (upper = major, lower = minor, "°" = diminished, leading "b" = flat degree, "7" = seventh)
//   melody:  [scaleDegree, startBeat, durationBeats] over the 4-bar phrase;
//            degree 1..7 = scale degrees, 8..14 = an octave up, -1..-7 = an octave down
//   bass:    a style name: root | root-fifth | octave | walking | syncopated
//   drums:   step grids per bar (one char per 16th note: x = hit, o = accent, . = rest)
//
// Feature tags (genre, mode, tempo, rhythm, energy, timeSignature) are used by model_2 for retrieval.

/**
 * @typedef {{ id: string, name: string, description: string, genre: string, mode: string, tempo: number,
 *   rhythm: string, energy: number, timeSignature: string, chords: string[], melody: number[][],
 *   bass: string, drums: { kick: string, snare: string, hat: string } }} Pattern
 */

/** @type {Pattern[]} */
export const MUSIC_PATTERNS = [
  {
    id: 'sunny-pop', name: 'Sunny Pop Loop', description: 'Classic four-chord pop with a bouncy hook.',
    genre: 'pop', mode: 'major', tempo: 112, rhythm: 'straight', energy: 4, timeSignature: '4/4',
    chords: ['I', 'V', 'vi', 'IV'],
    melody: [[5, 0, 1], [5, 1, 0.5], [6, 1.5, 0.5], [5, 2, 1], [3, 3, 1], [2, 4, 1], [2, 5, 0.5], [3, 5.5, 0.5], [5, 6, 2], [3, 8, 1], [1, 9, 1], [3, 10, 1], [6, 11, 1], [4, 12, 1], [3, 13, 1], [2, 14, 2]],
    bass: 'root-fifth', drums: { kick: 'x.......x.x.....', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.' },
  },
  {
    id: 'heartfelt-ballad', name: 'Heartfelt Ballad', description: 'Slow, warm progression with long melody notes.',
    genre: 'ballad', mode: 'major', tempo: 72, rhythm: 'straight', energy: 2, timeSignature: '4/4',
    chords: ['I', 'vi', 'IV', 'V'],
    melody: [[3, 0, 2], [2, 2, 1], [1, 3, 1], [1, 4, 2], [6, 6, 2], [6, 8, 1.5], [5, 9.5, 0.5], [4, 10, 2], [2, 12, 1], [3, 13, 1], [5, 14, 2]],
    bass: 'root', drums: { kick: 'x.........x.....', snare: '........x.......', hat: 'x...x...x...x...' },
  },
  {
    id: 'garage-rock', name: 'Garage Rock Riff', description: 'Driving power chords with a punchy beat.',
    genre: 'rock', mode: 'major', tempo: 140, rhythm: 'driving', energy: 5, timeSignature: '4/4',
    chords: ['I', 'bVII', 'IV', 'I'],
    melody: [[1, 0, 0.5], [1, 0.5, 0.5], [3, 1, 1], [4, 2, 0.5], [5, 2.5, 1.5], [7, 4, 1], [6, 5, 1], [5, 6, 2], [4, 8, 1], [6, 9, 1], [5, 10, 1], [4, 11, 1], [3, 12, 1], [2, 13, 1], [1, 14, 2]],
    bass: 'octave', drums: { kick: 'x.x.....x.x.....', snare: '....o.......o...', hat: 'xxxxxxxxxxxxxxxx' },
  },
  {
    id: 'boom-bap', name: 'Boom Bap Groove', description: 'Laid-back minor hip-hop loop with a swung feel.',
    genre: 'hip-hop', mode: 'minor', tempo: 90, rhythm: 'swing', energy: 3, timeSignature: '4/4',
    chords: ['i', 'bVI', 'iv', 'v'],
    melody: [[5, 0, 0.5], [8, 1.5, 0.5], [7, 2, 1], [5, 3.5, 0.5], [3, 4, 1.5], [4, 6, 0.5], [3, 6.5, 1.5], [5, 8, 0.5], [6, 9.5, 0.5], [5, 10, 1], [4, 12, 1], [2, 13, 1], [1, 14, 2]],
    bass: 'syncopated', drums: { kick: 'x......x..x.....', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.xx' },
  },
  {
    id: 'neon-edm', name: 'Neon Dance', description: 'Four-on-the-floor electronic loop with arpeggio-like lead.',
    genre: 'electronic', mode: 'minor', tempo: 126, rhythm: 'driving', energy: 5, timeSignature: '4/4',
    chords: ['i', 'bVII', 'bVI', 'bVII'],
    melody: [[1, 0, 0.5], [3, 0.5, 0.5], [5, 1, 0.5], [8, 1.5, 0.5], [7, 2, 1], [5, 3, 1], [8, 4, 0.5], [7, 4.5, 0.5], [5, 5, 1], [3, 6, 2], [6, 8, 1], [5, 9, 1], [3, 10, 1], [5, 11, 1], [7, 12, 1], [8, 13, 3]],
    bass: 'octave', drums: { kick: 'x...x...x...x...', snare: '....x.......x...', hat: '..x...x...x...x.' },
  },
  {
    id: 'lofi-study', name: 'Lo-fi Study Loop', description: 'Dreamy seventh chords, swung and relaxed.',
    genre: 'lo-fi', mode: 'major', tempo: 78, rhythm: 'swing', energy: 2, timeSignature: '4/4',
    chords: ['IVM7', 'iii7', 'ii7', 'IM7'],
    melody: [[6, 0, 1.5], [5, 1.5, 0.5], [3, 2, 2], [5, 4, 1], [3, 5, 1], [2, 6, 2], [4, 8, 1.5], [3, 9.5, 0.5], [1, 10, 2], [2, 12, 1], [3, 13, 3]],
    bass: 'root', drums: { kick: 'x......x..x.....', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.' },
  },
  {
    id: 'jazz-251', name: 'Jazz ii–V–I', description: 'Swinging walking bass under a ii–V–I turnaround.',
    genre: 'jazz', mode: 'major', tempo: 120, rhythm: 'swing', energy: 3, timeSignature: '4/4',
    chords: ['ii7', 'V7', 'IM7', 'vi7'],
    melody: [[4, 0, 1], [6, 1, 0.5], [8, 1.5, 1.5], [7, 3, 1], [5, 4, 1], [4, 5, 0.5], [2, 5.5, 1.5], [7, 7, 1], [8, 8, 2], [5, 10, 1], [3, 11, 1], [6, 12, 1], [5, 13, 1], [3, 14, 2]],
    bass: 'walking', drums: { kick: 'x.........x.....', snare: '....x.......x...', hat: 'x..xx..xx..xx..x' },
  },
  {
    id: 'campfire-folk', name: 'Campfire Folk Waltz', description: 'Gentle three-beat strum with a singable tune.',
    genre: 'folk', mode: 'major', tempo: 96, rhythm: 'straight', energy: 2, timeSignature: '3/4',
    chords: ['I', 'IV', 'V', 'I'],
    melody: [[1, 0, 1], [3, 1, 1], [5, 2, 1], [6, 3, 2], [4, 5, 1], [5, 6, 1], [4, 7, 1], [2, 8, 1], [3, 9, 3]],
    bass: 'root-fifth', drums: { kick: 'x...........', snare: '....x...x...', hat: 'x.x.x.x.x.x.' },
  },
  {
    id: 'epic-cinematic', name: 'Epic Cinematic Rise', description: 'Big minor progression for heroic or dramatic moments.',
    genre: 'cinematic', mode: 'minor', tempo: 100, rhythm: 'half-time', energy: 4, timeSignature: '4/4',
    chords: ['i', 'bVI', 'bIII', 'bVII'],
    melody: [[1, 0, 2], [5, 2, 2], [6, 4, 3], [5, 7, 1], [3, 8, 2], [5, 10, 2], [7, 12, 2], [8, 14, 2]],
    bass: 'octave', drums: { kick: 'x.......x.......', snare: '........o.......', hat: 'x...x...x...x...' },
  },
  {
    id: 'funky-strut', name: 'Funky Strut', description: 'Syncopated dominant-seventh funk vamp.',
    genre: 'funk', mode: 'major', tempo: 104, rhythm: 'syncopated', energy: 4, timeSignature: '4/4',
    chords: ['I7', 'IV7', 'I7', 'V7'],
    melody: [[1, 0, 0.5], [3, 0.75, 0.25], [5, 1.5, 0.5], [7, 2.5, 0.5], [8, 3, 1], [6, 4.5, 0.5], [5, 5, 0.5], [3, 6, 1], [1, 8, 0.5], [3, 8.75, 0.25], [4, 9.5, 0.5], [5, 10.5, 1.5], [7, 12, 0.5], [5, 12.75, 0.75], [1, 14, 2]],
    bass: 'syncopated', drums: { kick: 'x..x..x...x..x..', snare: '....x..x....x...', hat: 'xxxxxxxxxxxxxxxx' },
  },
  {
    id: 'island-reggae', name: 'Island Skank', description: 'Off-beat chords with a one-drop beat.',
    genre: 'reggae', mode: 'major', tempo: 84, rhythm: 'syncopated', energy: 2, timeSignature: '4/4',
    chords: ['I', 'IV', 'V', 'IV'],
    melody: [[3, 0, 1], [5, 1, 1], [6, 2, 2], [6, 4, 1], [5, 5, 1], [3, 6, 2], [2, 8, 1], [3, 9, 1], [5, 10, 2], [3, 12, 1], [2, 13, 1], [1, 14, 2]],
    bass: 'syncopated', drums: { kick: '........x.......', snare: '........x.......', hat: '..x...x...x...x.' },
  },
  {
    id: 'pixel-quest', name: 'Pixel Quest', description: 'Fast, bright chiptune adventure loop.',
    genre: 'chiptune', mode: 'major', tempo: 150, rhythm: 'driving', energy: 5, timeSignature: '4/4',
    chords: ['I', 'vi', 'IV', 'V'],
    melody: [[1, 0, 0.5], [5, 0.5, 0.5], [8, 1, 0.5], [5, 1.5, 0.5], [6, 2, 1], [5, 3, 1], [3, 4, 0.5], [5, 4.5, 0.5], [6, 5, 0.5], [8, 5.5, 0.5], [9, 6, 2], [8, 8, 0.5], [6, 8.5, 0.5], [4, 9, 1], [6, 10, 1], [5, 11, 1], [7, 12, 1], [9, 13, 1], [8, 14, 2]],
    bass: 'octave', drums: { kick: 'x.......x.......', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.' },
  },
  {
    id: 'rainy-minor', name: 'Rainy Day Minor', description: 'Melancholic minor pop with a gentle pulse.',
    genre: 'pop', mode: 'minor', tempo: 88, rhythm: 'straight', energy: 2, timeSignature: '4/4',
    chords: ['i', 'iv', 'bVII', 'bIII'],
    melody: [[5, 0, 1], [3, 1, 1], [4, 2, 1], [3, 3, 1], [2, 4, 2], [1, 6, 2], [3, 8, 1], [4, 9, 1], [5, 10, 2], [7, 12, 1], [5, 13, 1], [3, 14, 2]],
    bass: 'root', drums: { kick: 'x.......x.......', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.' },
  },
  {
    id: 'six-eight-lullaby', name: 'Six-Eight Lullaby', description: 'Rocking 6/8 feel for calm, dreamy pieces.',
    genre: 'cinematic', mode: 'major', tempo: 66, rhythm: 'straight', energy: 1, timeSignature: '6/8',
    chords: ['I', 'iii', 'IV', 'V'],
    melody: [[3, 0, 1.5], [2, 1.5, 1.5], [1, 3, 1.5], [3, 4.5, 1.5], [6, 6, 1.5], [5, 7.5, 1.5], [4, 9, 1.5], [2, 10.5, 1.5]],
    bass: 'root-fifth', drums: { kick: 'x.....x.....', snare: '............', hat: '..x..x..x..x' },
  },
];

/** @param {string} id */
export function getPattern(id) {
  return MUSIC_PATTERNS.find((p) => p.id === id);
}
