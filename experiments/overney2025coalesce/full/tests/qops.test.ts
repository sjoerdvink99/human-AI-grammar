import { describe, expect, it } from "vitest";
import * as Q from "../client/src/qops";
import { assignmentSignature, type Questionnaire } from "../shared/schemas";

const q: Questionnaire = {
  title: "T",
  sections: [
    { id: "s1", title: "A", cells: [{ id: "c1", kind: "question", text: "one" }, { id: "c2", kind: "text", text: "intro" }] },
    { id: "s2", title: "B", cells: [{ id: "c3", kind: "question", text: "three" }] },
  ],
};

describe("questionnaire operations (process 3)", () => {
  it("never mutates the previous version", () => {
    const n = Q.updateCell(q, { sectionId: "s1", cellId: "c1" }, { text: "uno" });
    expect(q.sections[0].cells[0].text).toBe("one");
    expect(n.sections[0].cells[0].text).toBe("uno");
  });
  it("moves a cell across a section boundary", () => {
    const r = Q.moveCell(q, { sectionId: "s2", cellId: "c3" }, -1);
    expect(r.q.sections[0].cells.map((c) => c.id)).toEqual(["c1", "c2", "c3"]);
    expect(r.ref.sectionId).toBe("s1");
  });
  it("adds and deletes cells and sections", () => {
    const { q: a, id } = Q.addCell(q, "s2", { kind: "question", text: "new" });
    expect(a.sections[1].cells.at(-1)!.id).toBe(id);
    expect(Q.deleteCell(a, { sectionId: "s2", cellId: id }).sections[1].cells).toHaveLength(1);
    expect(Q.deleteSection(q, "s1").sections).toHaveLength(1);
    expect(Q.moveSection(q, "s2", -1).sections[0].id).toBe("s2");
  });
  it("assignment signature changes when question wording or topics change", () => {
    const sig = assignmentSignature(q, ["x"]);
    expect(assignmentSignature(Q.updateCell(q, { sectionId: "s2", cellId: "c3" }, { text: "3" }), ["x"])).not.toBe(sig);
    expect(assignmentSignature(q, ["x", "y"])).not.toBe(sig);
    expect(assignmentSignature(Q.setTitle(q, "other"), ["x"])).toBe(sig);
  });
});
