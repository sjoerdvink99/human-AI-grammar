import { getSystem, listSystems } from "@/db/queries";
import { buildEntry } from "@/domain/systems/corpus";
import type { SystemEntry, SystemRecord } from "@/domain/systems/types";

/** Raw records for client pages; they derive entries with useEntries to keep the page payload small. */
export function loadRecords(): SystemRecord[] {
  return listSystems();
}

export function loadEntries(): SystemEntry[] {
  return listSystems().map(buildEntry);
}

export function loadEntry(id: number): SystemEntry | undefined {
  const record = Number.isInteger(id) ? getSystem(id) : undefined;
  return record && buildEntry(record);
}
