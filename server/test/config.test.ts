import { afterEach, describe, expect, it, vi } from "vitest";
import path from "node:path";
import { readEnvStorage, readPort, requireEnv } from "../src/config.js";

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

describe("the storage in .env", () => {
  const COMPLETE = { NOTION_TOKEN: "ntn_fake123", NOTION_DATA_SOURCE_ID: "440d", LISTLY_USER: "Alex" };
  const set = (values: Partial<typeof COMPLETE>) => {
    for (const name of Object.keys(COMPLETE)) vi.stubEnv(name, values[name as keyof typeof COMPLETE] ?? "");
  };

  it("is Notion when all three values are there", () => {
    set(COMPLETE);
    expect(readEnvStorage()).toEqual({ kind: "notion", user: "Alex", notionToken: "ntn_fake123", dataSourceId: "440d" });
  });

  it("is none when nothing is filled in, as in a fresh copy of the example", () => {
    set({});
    expect(readEnvStorage()).toBeNull();
    vi.stubEnv("LISTLY_USER", "  ");
    expect(readEnvStorage()).toBeNull();
  });

  it.each([
    [{ LISTLY_USER: "Alex" }, "NOTION_TOKEN is not set"],
    [{ NOTION_TOKEN: "ntn_fake123" }, "NOTION_DATA_SOURCE_ID is not set"],
    [{ NOTION_TOKEN: "ntn_fake123", NOTION_DATA_SOURCE_ID: "440d" }, "LISTLY_USER is not set"],
    [{ ...COMPLETE, NOTION_TOKEN: "ntn fake123" }, "NOTION_TOKEN is malformed"],
  ])("is an error when it is incomplete or malformed: %o", (values, message) => {
    set(values);
    expect(() => readEnvStorage()).toThrow(message);
  });
});

describe("LISTLY_HOME", () => {
  const load = async (home: string) => {
    vi.stubEnv("LISTLY_HOME", home);
    vi.resetModules();
    return import("../src/config.js");
  };

  it("holds the data and the browser profiles, while the page stays with the code", async () => {
    const home = path.resolve("/somewhere/Größe d'Or 1");
    const { DIRS, ROOT, SETTINGS_FILE, STORAGE_FILE } = await load(home);
    expect(DIRS.data).toBe(path.join(home, "data"));
    for (const dir of [DIRS.photoCache, DIRS.photoFolders, DIRS.categories, DIRS.products]) {
      expect(path.dirname(dir)).toBe(DIRS.data);
    }
    expect(DIRS.browserProfiles).toBe(path.join(home, "browser-profiles"));
    expect(SETTINGS_FILE).toBe(path.join(home, "data", "settings.json"));
    expect(STORAGE_FILE).toBe(path.join(home, "data", "storage.json"));
    expect(DIRS.frontend).toBe(path.join(ROOT, "frontend", "dist"));
  });

  it.each(["", "  "])("is the folder of the code when it is %j", async (home) => {
    const { DIRS, ROOT } = await load(home);
    expect(DIRS.data).toBe(path.join(ROOT, "data"));
    expect(DIRS.browserProfiles).toBe(path.join(ROOT, "browser-profiles"));
  });
});
