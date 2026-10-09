import express from "express";
import path from "node:path";
import { z } from "zod";
import * as steps from "./steps.ts";

const B = steps.RequestBodies;

function route<S extends z.ZodTypeAny>(schema: S, handler: (body: z.infer<S>) => Promise<unknown>): express.RequestHandler {
  return async (req, res) => {
    const body = schema.safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: body.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") });
    try {
      res.json(await handler(body.data));
    } catch (e) {
      res.status(502).json({ error: e instanceof Error ? e.message : String(e) });
    }
  };
}

export function createApp() {
  const app = express();
  app.use(express.json({ limit: "1mb" }));

  app.post("/api/intake-question", route(B.intakeQuestion, (b) => steps.generateIntakeQuestion(b.advisor_prompt)));
  app.post("/api/followup-question", route(B.followupQuestion, (b) => steps.generateFollowupQuestion(b.activity_context)));
  app.post("/api/activity-summary", route(B.activitySummary, (b) => steps.composeActivitySummary(b.activity_context)));
  app.post("/api/activity-options", route(B.activityOptions, async (b) => {
    const { options } = await steps.generateActivityOptions(b.activity_summary);
    return { options: options.map((o, i) => ({ ...o, id: `opt-${i + 1}` })) };
  }));
  app.post("/api/counterproposal", route(B.counterproposal, (b) => steps.generateCounterproposal(b.preferred_option, b.preference_reason)));
  app.post("/api/counterproposal/modify", route(B.modifyCounterproposal, (b) => steps.modifyCounterproposal(b.counterproposal, b.negotiation_response)));
  app.post("/api/final-decision", route(B.finalDecision, (b) => steps.composeFinalDecision(b.agreed_option)));

  if (process.env.NODE_ENV === "production") {
    const dist = path.resolve("dist");
    app.use(express.static(dist));
    app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
  }
  return app;
}
