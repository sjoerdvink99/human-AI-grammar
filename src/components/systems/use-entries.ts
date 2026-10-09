import { useMemo } from "react";
import { buildEntry } from "@/domain/systems/corpus";
import type { SystemEntry, SystemRecord } from "@/domain/systems/types";

// Pages ship raw records and derive entries in the browser: parse results, features and search text
// are roughly two thirds of an entry, and sending them made every corpus page payload ~5.5 MB.
// The cache keeps the derived entries across client-side navigations between tabs.
const cache = new Map<number, { fingerprint: string; entry: SystemEntry }>();

const fingerprint = (record: SystemRecord) =>
  `${new Date(record.paper.updatedAt).getTime()}|${record.name}|${record.processes.map((process) => process.rawExpression).join("\n")}`;

function toEntry(record: SystemRecord): SystemEntry {
  const key = fingerprint(record);
  const hit = cache.get(record.id);
  if (hit?.fingerprint === key) return hit.entry;
  const entry = buildEntry(record);
  cache.set(record.id, { fingerprint: key, entry });
  return entry;
}

export function useEntries(records: SystemRecord[]): SystemEntry[] {
  return useMemo(() => records.map(toEntry), [records]);
}
