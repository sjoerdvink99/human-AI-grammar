// dataset: bundled synthetic restaurant records + CSV parsing for uploads.
import { Dataset, Row } from '../shared/types.ts';

const NAMES = ['The Golden Palace', 'Blue Spice', 'The Eagle', 'Zizzi', 'Aromi', 'The Punter', 'Cotto', 'Fitzbillies', 'The Mill', 'Loch Fyne', 'Wildwood', 'Strada', 'The Rice Boat', 'Giraffe', 'Clowns', 'Alimentum', 'Browns Cambridge', 'The Phoenix', 'Bibimbap House', 'The Wrestlers'];
const EAT = ['restaurant', 'coffee shop', 'pub'];
const FOOD = ['English', 'Italian', 'French', 'Chinese', 'Indian', 'Japanese', 'Fast food'];
const PRICE = ['less than £20', '£20-25', 'more than £30', 'cheap', 'moderate', 'high'];
const RATING = ['low', 'average', 'high', '1 out of 5', '3 out of 5', '5 out of 5'];
const AREA = ['city centre', 'riverside'];
const FAMILY = ['yes', 'no'];
const NEAR = ['', '', 'Café Sicilia', 'The Sorrento', 'Raja Indian Cuisine', 'Burger King', 'Express by Holiday Inn', 'Crowne Plaza Hotel'];

export const COLUMNS = ['name', 'eatType', 'food', 'priceRange', 'customerRating', 'area', 'familyFriendly', 'near'];

export function syntheticDataset(n = 60, seed = 7): Dataset {
  let s = seed;
  const rand = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  const pick = <T,>(a: T[]) => a[Math.floor(rand() * a.length)];
  const rows: Row[] = [];
  for (let i = 0; i < n; i++) {
    const r: Row = {
      name: pick(NAMES),
      eatType: pick(EAT),
      food: pick(FOOD),
      priceRange: pick(PRICE),
      customerRating: pick(RATING),
      area: pick(AREA),
      familyFriendly: pick(FAMILY),
      near: pick(NEAR),
    };
    // E2E-style sparsity: drop some optional fields
    for (const f of ['priceRange', 'customerRating', 'familyFriendly', 'food']) if (rand() < 0.2) r[f] = '';
    rows.push(r);
  }
  return { columns: COLUMNS, rows };
}

/** Minimal CSV parser (quotes, commas, newlines inside quotes). */
export function parseCsv(text: string): Dataset {
  const records: string[][] = [];
  let field = '', row: string[] = [], q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((x) => x.trim() !== '')) records.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((x) => x.trim() !== '')) records.push(row);
  if (records.length < 2) throw new Error('CSV needs a header row and at least one data row');
  const columns = records[0].map((h, i) => (h.trim() || `col${i}`).replace(/[^A-Za-z0-9_]/g, '_'));
  if (columns.includes('other')) throw new Error('"other" is reserved as a state name');
  const rows = records.slice(1).map((r) => Object.fromEntries(columns.map((c, i) => [c, (r[i] ?? '').trim()])));
  return { columns, rows };
}
