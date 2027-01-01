import { describe, expect, it } from "vitest";

import { guideLede, guideNotes, guideSteps } from "./guide";

const textOf = (storage: "local" | "notion") =>
  [guideLede(storage), ...[...guideSteps(storage), ...guideNotes(storage)].flatMap(({ title, body }) => [title, ...body])].join("\n");

describe("the guide", () => {
  it("speaks of one person and this computer with local storage", () => {
    const text = textOf("local");
    expect(text).toContain("on this computer");
    expect(text).not.toMatch(/notion|both of you|each of you|one of you|two people|other computer|shared/i);
    expect(text).not.toMatch(/restore/i);
  });

  it("tells about the shared database with Notion, and suits one person too", () => {
    const text = textOf("notion");
    expect(text).toContain("Notion trash");
    expect(text).toContain("If you share");
    expect(text).not.toMatch(/both of you/i);
  });

  it("has the same steps for both", () => {
    expect(guideSteps("local").map(({ id }) => id)).toEqual(guideSteps("notion").map(({ id }) => id));
  });
});
