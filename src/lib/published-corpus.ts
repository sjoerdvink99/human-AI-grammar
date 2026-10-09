import { readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { buildEntry, recordFromInput } from "@/domain/systems/corpus";
import { systemInputSchema } from "@/domain/systems/schema";
import type { SystemEntry } from "@/domain/systems/types";

const file = path.join(process.cwd(), "corpus", "systems.json");

export function loadPublishedEntries(): SystemEntry[] {
  return z
    .array(systemInputSchema)
    .parse(JSON.parse(readFileSync(file, "utf8")))
    .map((input, index) => buildEntry(recordFromInput(input, index + 1)));
}
