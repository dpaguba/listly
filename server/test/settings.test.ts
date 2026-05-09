import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createSettings, type Settings } from "../src/settings.js";

const DEFAULTS: Settings = {
  seller_postal_code: null,
  seller_city: null,
  default_currency: "EUR",
  stop_before_submit: false,
  direct_buy: false,
};

let dir: string;
let file: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "listly-settings-"));
  file = path.join(dir, "settings.json");
});
afterEach(() => rm(dir, { recursive: true }));

describe("settings", () => {
  it("gives the defaults and a warning while there is no file, and creates none", async () => {
    const { settings, warning } = await createSettings(file).read();
    expect(settings).toEqual(DEFAULTS);
    expect(warning).toContain("defaults");
    expect(await readdir(dir)).toEqual([]);
  });

  it.each(["{ broken", "[]", '{"stop_before_submit": "yes"}'])(
    "gives the defaults and a warning for the damaged file %s, and leaves it alone",
    async (content) => {
      await writeFile(file, content);
      const { settings, warning } = await createSettings(file).read();
      expect(settings).toEqual(DEFAULTS);
      expect(warning).toContain(file);
      expect(await readFile(file, "utf8")).toBe(content);
    },
  );

  it("reads back what was saved, without a warning", async () => {
    const saved = { ...DEFAULTS, seller_postal_code: "10115", seller_city: "Berlin", stop_before_submit: true };
    const settings = createSettings(path.join(dir, "new", "settings.json"));
    expect(await settings.write(saved)).toEqual(saved);
    expect(await settings.read()).toEqual({ settings: saved, warning: null });
    expect(await readdir(path.join(dir, "new"))).toEqual(["settings.json"]);
  });

  it("stores blank texts as not set", async () => {
    const settings = createSettings(file);
    await settings.write({ ...DEFAULTS, seller_postal_code: "  ", seller_city: "", default_currency: " " });
    expect((await settings.read()).settings).toEqual(DEFAULTS);
  });

  it("uses the default for a setting an older file does not have", async () => {
    await writeFile(file, '{"seller_city": "Berlin"}');
    expect(await createSettings(file).read()).toEqual({
      settings: { ...DEFAULTS, seller_city: "Berlin" },
      warning: null,
    });
  });
});
