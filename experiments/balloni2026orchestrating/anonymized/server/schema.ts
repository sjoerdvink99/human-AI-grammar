import { z, type ZodType } from "zod";

/** JSON Schema for the CLI's --json-schema flag (structured output). */
export function zodToJsonSchema(schema: ZodType): object {
  const js = z.toJSONSchema(schema, { target: "draft-7", io: "input" }) as Record<string, unknown>;
  delete js.$schema;
  return js;
}
