// dataset_1: a table of structured records to be described in text.
// Bundled synthetic restaurant table, generated deterministically from a seed.

export type Row = Record<string, string>;

export const FIELDS: { name: string; values: string[] }[] = [
  { name: 'name', values: [] },
  { name: 'eatType', values: ['restaurant', 'pub', 'coffee shop'] },
  { name: 'food', values: ['Italian', 'French', 'Chinese', 'Indian', 'Japanese', 'English', 'Fast food'] },
  { name: 'priceRange', values: ['cheap', 'moderate', 'high', 'less than £20', '£20-25', 'more than £30'] },
  { name: 'customerRating', values: ['low', 'average', 'high', '1 out of 5', '3 out of 5', '5 out of 5'] },
  { name: 'area', values: ['city centre', 'riverside'] },
  { name: 'familyFriendly', values: ['yes', 'no'] },
  { name: 'near', values: ['', 'The Bakers', 'Café Sicilia', 'Raja Indian Cuisine', 'Burger King', 'The Portland Arms', 'Crowne Plaza Hotel'] },
];

const NAMES = [
  'The Golden Curry', 'Blue Spice', 'The Eagle', 'Aromi', 'The Wrestlers', 'Fitzbillies', 'Green Man',
  'The Mill', 'Zizzi', 'Cotto', 'The Phoenix', 'Strada', 'Loch Fyne', 'The Cricketers', 'Alimentum',
  'Browns Cambridge', 'The Twenty Two', 'Clowns', 'The Punter', 'Wildwood',
];

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeDataset(n = 60, seed = 7): Row[] {
  const rnd = mulberry32(seed);
  const pick = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];
  const rows: Row[] = [];
  for (let i = 0; i < n; i++) {
    const row: Row = { id: String(i + 1), name: NAMES[i % NAMES.length] };
    for (const f of FIELDS.slice(1)) {
      // leave some fields empty to vary the record shape, as real data-to-text sets do
      const optional = ['priceRange', 'customerRating', 'familyFriendly', 'near'].includes(f.name);
      row[f.name] = optional && rnd() < 0.25 ? '' : pick(f.values);
    }
    rows.push(row);
  }
  return rows;
}

export const DATASET = makeDataset();

/** fields with a value, excluding the id */
export function filledFields(row: Row): [string, string][] {
  return Object.entries(row).filter(([k, v]) => k !== 'id' && v !== '');
}
