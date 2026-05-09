import { afterEach, describe, expect, it, vi } from "vitest";
import { readPort, requireEnv } from "../src/config.js";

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

  it("says where a missing Notion value comes from", () => {
    expect(messageFor("NOTION_TOKEN", "")).toContain("integration");
    expect(messageFor("NOTION_DATA_SOURCE_ID", "")).toContain("npm run setup:notion");
  });
});

describe("readPort", () => {
  it("is 4310 unless LISTLY_PORT says otherwise", () => {
    vi.stubEnv("LISTLY_PORT", "");
    expect(readPort()).toBe(4310);
    vi.stubEnv("LISTLY_PORT", "5000");
    expect(readPort()).toBe(5000);
  });

  it.each(["abc", "0", "70000", "80.5"])("refuses %s", (value) => {
    vi.stubEnv("LISTLY_PORT", value);
    expect(() => readPort()).toThrow("LISTLY_PORT");
  });
});
