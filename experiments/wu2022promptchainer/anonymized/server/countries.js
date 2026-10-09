// tool_3: a deterministic local "external API" — a small country facts database.
// Values are approximate reference figures (population in millions).
export const COUNTRIES = [
  { name: 'France', capital: 'Paris', continent: 'Europe', population_m: 68, language: 'French', currency: 'Euro' },
  { name: 'Germany', capital: 'Berlin', continent: 'Europe', population_m: 84, language: 'German', currency: 'Euro' },
  { name: 'Netherlands', capital: 'Amsterdam', continent: 'Europe', population_m: 18, language: 'Dutch', currency: 'Euro' },
  { name: 'Spain', capital: 'Madrid', continent: 'Europe', population_m: 48, language: 'Spanish', currency: 'Euro' },
  { name: 'Italy', capital: 'Rome', continent: 'Europe', population_m: 59, language: 'Italian', currency: 'Euro' },
  { name: 'United Kingdom', capital: 'London', continent: 'Europe', population_m: 68, language: 'English', currency: 'Pound sterling' },
  { name: 'Japan', capital: 'Tokyo', continent: 'Asia', population_m: 124, language: 'Japanese', currency: 'Yen' },
  { name: 'China', capital: 'Beijing', continent: 'Asia', population_m: 1410, language: 'Mandarin', currency: 'Renminbi' },
  { name: 'India', capital: 'New Delhi', continent: 'Asia', population_m: 1430, language: 'Hindi, English', currency: 'Rupee' },
  { name: 'South Korea', capital: 'Seoul', continent: 'Asia', population_m: 52, language: 'Korean', currency: 'Won' },
  { name: 'Brazil', capital: 'Brasília', continent: 'South America', population_m: 216, language: 'Portuguese', currency: 'Real' },
  { name: 'Argentina', capital: 'Buenos Aires', continent: 'South America', population_m: 46, language: 'Spanish', currency: 'Peso' },
  { name: 'United States', capital: 'Washington, D.C.', continent: 'North America', population_m: 335, language: 'English', currency: 'US dollar' },
  { name: 'Canada', capital: 'Ottawa', continent: 'North America', population_m: 40, language: 'English, French', currency: 'Canadian dollar' },
  { name: 'Mexico', capital: 'Mexico City', continent: 'North America', population_m: 129, language: 'Spanish', currency: 'Peso' },
  { name: 'Kenya', capital: 'Nairobi', continent: 'Africa', population_m: 55, language: 'Swahili, English', currency: 'Shilling' },
  { name: 'Nigeria', capital: 'Abuja', continent: 'Africa', population_m: 224, language: 'English', currency: 'Naira' },
  { name: 'Egypt', capital: 'Cairo', continent: 'Africa', population_m: 112, language: 'Arabic', currency: 'Egyptian pound' },
  { name: 'Australia', capital: 'Canberra', continent: 'Oceania', population_m: 27, language: 'English', currency: 'Australian dollar' },
  { name: 'New Zealand', capital: 'Wellington', continent: 'Oceania', population_m: 5, language: 'English, Māori', currency: 'NZ dollar' },
];

const ALIASES = { usa: 'United States', us: 'United States', america: 'United States', uk: 'United Kingdom', britain: 'United Kingdom', england: 'United Kingdom', holland: 'Netherlands', korea: 'South Korea' };

function norm(s) { return String(s).toLowerCase().replace(/^the\s+/, '').replace(/[^a-z\s.]/g, '').trim(); }

// query record: { op: 'lookup', names: string[] }
export function executeQuery(query) {
  if (!query || query.op !== 'lookup' || !Array.isArray(query.names)) throw new Error('invalid query record');
  return query.names.map((raw) => {
    const n = norm(raw);
    const target = ALIASES[n] ? norm(ALIASES[n]) : n;
    const hit = COUNTRIES.find((c) => norm(c.name) === target);
    return hit ? { query: raw, found: true, ...hit } : { query: raw, found: false };
  });
}
