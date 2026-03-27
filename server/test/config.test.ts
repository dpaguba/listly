import { afterEach, describe, expect, it, vi } from "vitest";
import { requireEnv } from "../src/config.js";

afterEach(() => vi.unstubAllEnvs());

function messageFor(name: string, value: string): string {
  vi.stubEnv(name, value);
  try {
    requireEnv(name);
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error(`${name} was accepted`);
}

describe("requireEnv", () => {
  it("returns a well-formed value without surrounding spaces", () => {
    vi.stubEnv("NOTION_TOKEN", " ntn_fake123 ");
    expect(requireEnv("NOTION_TOKEN")).toBe("ntn_fake123");
    vi.stubEnv("LISTLY_USER", "Діма P.");
    expect(requireEnv("LISTLY_USER")).toBe("Діма P.");
  });

  // An unclosed quote in .env makes a value run on into the following lines.
  it.each([
    ["NOTION_TOKEN", '"ntn_fake123\nLISTLY_USER=Ben'],
    ["NOTION_TOKEN", "ntn_fake123 ntn_fake123"],
    ["NOTION_DATA_SOURCE_ID", '"440d\nNOTION_TOKEN=ntn_fake123'],
    ["LISTLY_USER", '"Ben\nNOTION_TOKEN=ntn_fake123'],
  ])("names a malformed %s without showing its value", (name, value) => {
    const message = messageFor(name, value);
    expect(message).toContain(name);
    expect(message).not.toMatch(/fake123|Ben|440d/);
  });

  it("names a missing variable", () => {
    expect(messageFor("NOTION_TOKEN", "")).toContain("NOTION_TOKEN is not set");
  });
});
