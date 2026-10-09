// tool_2: financial data retrieval API (SEC EDGAR XBRL company concepts).
// Process 5 — [tool_2 match]: script + time_range -> chart_data (per attribute).
import type { FinancialAttribute, KnowledgeEntry, Script, Table, TimeRange } from '../shared/types.ts';

// SEC asks automated clients to identify themselves; a generic client name is used here.
const UA = process.env.SEC_USER_AGENT || 'SystemX-DataVideo research-prototype admin@example.com';

let tickerCache: Record<string, number> | null = null;

async function getJson(url: string): Promise<any> {
  const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
  if (!r.ok) throw new Error(`EDGAR ${r.status} for ${url}`);
  return r.json();
}

export async function lookupCik(ticker: string, company: string): Promise<number> {
  if (!tickerCache) {
    const data = await getJson('https://www.sec.gov/files/company_tickers.json');
    tickerCache = {};
    for (const v of Object.values<any>(data)) {
      tickerCache[String(v.ticker).toUpperCase()] = v.cik_str;
      tickerCache[`NAME:${String(v.title).toUpperCase()}`] = v.cik_str;
    }
  }
  const byTicker = ticker && tickerCache[ticker.toUpperCase()];
  if (byTicker) return byTicker;
  const name = company.toUpperCase();
  const hit = Object.entries(tickerCache).find(([k]) => k.startsWith('NAME:') && k.includes(name));
  if (!hit) throw new Error(`Company "${company || ticker}" not found on EDGAR`);
  return hit[1];
}

/** Annual values (≈12-month duration facts, or instant facts for balance-sheet items) within the time range. */
async function fetchConcept(cik: number, concept: string, range: TimeRange): Promise<Table | null> {
  const url = `https://data.sec.gov/api/xbrl/companyconcept/CIK${String(cik).padStart(10, '0')}/us-gaap/${concept}.json`;
  let data: any;
  try {
    data = await getJson(url);
  } catch {
    return null;
  }
  const unitKey = Object.keys(data.units ?? {})[0];
  if (!unitKey) return null;
  const byYear = new Map<number, number>();
  for (const f of data.units[unitKey] as any[]) {
    if (!String(f.form).startsWith('10-K')) continue;
    const end = new Date(f.end);
    if (f.start) {
      const days = (end.getTime() - new Date(f.start).getTime()) / 86_400_000;
      if (days < 340 || days > 380) continue;
    }
    const year = end.getUTCFullYear();
    if (year < range.start || year > range.end) continue;
    byYear.set(year, f.val); // later filings overwrite earlier ones (restatements)
  }
  if (byYear.size === 0) return null;
  const scale = unitKey === 'USD' ? 1e9 : 1;
  const unit = unitKey === 'USD' ? 'USD bn' : unitKey;
  return {
    columns: ['year', 'metric', 'value', 'unit'],
    rows: [...byYear]
      .sort((a, b) => a[0] - b[0])
      .map(([year, val]) => ({ year, metric: concept, value: +(val / scale).toFixed(3), unit })),
  };
}

export async function matchFinancialData(
  script: Script,
  range: TimeRange,
  knowledge: KnowledgeEntry[],
): Promise<{ data: Partial<Record<FinancialAttribute, Table>>; missing: string[] }> {
  const cik = await lookupCik(script.ticker, script.company);
  const data: Partial<Record<FinancialAttribute, Table>> = {};
  const missing: string[] = [];
  const attrs = [...new Set(script.clips.map((c) => c.attribute))].filter((a) => a !== 'non-financial');
  for (const a of attrs) {
    const concepts = knowledge.find((k) => k.attribute === a)?.concepts ?? [];
    let table: Table | null = null;
    for (const c of concepts) {
      table = await fetchConcept(cik, c, range);
      if (table) break;
    }
    if (table) data[a] = table;
    else missing.push(a);
  }
  return { data, missing };
}
