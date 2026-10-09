import { describe, expect, it, beforeEach } from "vitest";
import request from "supertest";
import { createApp } from "./app.ts";
import { setProvider, type ModelRequest } from "./llm.ts";
import { agreedFrom, emptySession, followupLoopDone } from "../src/flow.ts";

let calls: ModelRequest[] = [];
let responses: unknown[] = [];

beforeEach(() => {
  calls = [];
  responses = [];
  setProvider(async (req) => {
    calls.push(req);
    return responses.shift();
  });
});

const app = createApp();
const ctx = { entries: [{ kind: "intake", question: "What do you want to do?", answer: "Get fitter, I have 30 min a day" }] };

describe("model steps", () => {
  it("1 intake question uses the advisor prompt", async () => {
    responses.push({ question: "What would you like to do more of?" });
    const r = await request(app).post("/api/intake-question").send({ advisor_prompt: "You are a hiking advisor." });
    expect(r.status).toBe(200);
    expect(r.body.question).toMatch(/do more/);
    expect(calls[0].system).toContain("hiking advisor");
  });

  it("3 follow-up sees the context transcript", async () => {
    responses.push({ sufficient: false, question: "Indoors or outdoors?" });
    const r = await request(app).post("/api/followup-question").send({ activity_context: ctx });
    expect(r.body).toEqual({ sufficient: false, question: "Indoors or outdoors?" });
    expect(calls[0].prompt).toContain("30 min a day");
  });

  it("6 options are validated (3-5) and retried once", async () => {
    responses.push({ options: [{ title: "Run", description: "Go running in the park daily." }] }); // invalid: only 1
    responses.push({
      options: [
        { title: "Run", description: "Go running in the park daily." },
        { title: "Swim", description: "Swim laps at the local pool." },
        { title: "Yoga", description: "Follow a 30 minute yoga video." },
      ],
    });
    const r = await request(app).post("/api/activity-options").send({ activity_summary: "Wants fitness, 30 min/day." });
    expect(r.status).toBe(200);
    expect(r.body.options.map((o: any) => o.id)).toEqual(["opt-1", "opt-2", "opt-3"]);
    expect(calls).toHaveLength(2);
  });

  it("reports invalid output after retries", async () => {
    responses.push({ nope: 1 }, { nope: 2 });
    const r = await request(app).post("/api/activity-summary").send({ activity_context: ctx });
    expect(r.status).toBe(502);
    expect(r.body.error).toMatch(/validation/);
  });

  it("9 counterproposal prompt only contains preferred option + reason", async () => {
    responses.push({ proposal: "Run 3x a week instead of daily.", justification: "Keeps the outdoors you like, less injury risk." });
    const r = await request(app)
      .post("/api/counterproposal")
      .send({ preferred_option: { id: "opt-1", title: "Run", description: "Run daily in the park." }, preference_reason: "I love being outside" });
    expect(r.status).toBe(200);
    expect(calls[0].prompt).toContain("I love being outside");
  });

  it("11 modify uses current counterproposal + response", async () => {
    responses.push({ proposal: "Run 4x a week.", justification: "Met you halfway on frequency." });
    const r = await request(app)
      .post("/api/counterproposal/modify")
      .send({ counterproposal: { proposal: "Run 3x a week instead of daily.", justification: "Less injury risk here." }, negotiation_response: "I want at least 4" });
    expect(r.body.proposal).toBe("Run 4x a week.");
    expect(calls[0].prompt).toContain("I want at least 4");
  });

  it("13 final decision", async () => {
    responses.push({ decision: "Run 4x a week.", plan: "Mon/Wed/Fri/Sun mornings, 30 min.", first_step: "Lay out shoes tonight." });
    const r = await request(app).post("/api/final-decision").send({ agreed_option: { source: "counterproposal", round: 2, text: "Run 4x a week." } });
    expect(r.body.first_step).toMatch(/shoes/);
  });

  it("rejects malformed requests", async () => {
    const r = await request(app).post("/api/followup-question").send({ activity_context: { entries: [] } });
    expect(r.status).toBe(400);
  });
});

describe("loops", () => {
  it("follow-up loop stops on sufficiency or cap", () => {
    expect(followupLoopDone(false, 0)).toBe(false);
    expect(followupLoopDone(true, 0)).toBe(true);
    expect(followupLoopDone(false, 3)).toBe(true);
  });

  it("agreed option can point at an earlier round or own preference", () => {
    const s = {
      ...emptySession(),
      preferred_option: { id: "opt-1", title: "Run", description: "Run daily." },
      rounds: [
        { counterproposal: { proposal: "A", justification: "a" }, negotiation_response: "no" },
        { counterproposal: { proposal: "B", justification: "b" } },
      ],
    };
    expect(agreedFrom(s, { round: 1 })).toEqual({ source: "counterproposal", round: 1, text: "A" });
    expect(agreedFrom(s, "preferred").source).toBe("preferred_option");
  });
});
