import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createSettings, type Settings } from "../src/settings.js";

const DEFAULTS: Settings = {
  seller_postal_code: null,
  seller_city: null,
  stop_before_submit: false,
  direct_buy: false,
  private_seller: true,
};

let dir: string;
let file: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "listly-settings-"));
  file = path.join(dir, "settings.json");
});
afterEach(() => rm(dir, { recursive: true }));

describe("settings", () => {
  it("gives the defaults on the first start, and creates no file", async () => {
    expect(await createSettings(file).read()).toEqual({ settings: DEFAULTS, warning: null, damaged: false });
    expect(await readdir(dir)).toEqual([]);
  });

  it("stops before submitting until something was saved, if asked to", async () => {
    const settings = createSettings(file, { stopAtFirst: true });
    expect(await settings.read()).toEqual({ settings: { ...DEFAULTS, stop_before_submit: true }, warning: null, damaged: false });
    await settings.write(DEFAULTS);
    expect((await settings.read()).settings).toEqual(DEFAULTS);
  });

  it.each(["{}", "{ broken"])("does not stop because of it once there is a file: %s", async (content) => {
    await writeFile(file, content);
    const { settings } = await createSettings(file, { stopAtFirst: true }).read();
    expect(settings.stop_before_submit).toBe(false);
  });

  it.each(["{ broken", "[]", '{"stop_before_submit": "yes"}'])(
    "gives the defaults and a warning for the damaged file %s, and leaves it alone",
    async (content) => {
      await writeFile(file, content);
      const { settings, warning, damaged } = await createSettings(file).read();
      expect(settings).toEqual(DEFAULTS);
      expect(damaged).toBe(true);
      expect(warning).toContain(file);
      expect(await readFile(file, "utf8")).toBe(content);
    },
  );

  it("reads back what was saved, without a warning", async () => {
    const saved = { ...DEFAULTS, seller_postal_code: "10115", seller_city: "Berlin", stop_before_submit: true };
    const settings = createSettings(path.join(dir, "new", "settings.json"));
    expect(await settings.write(saved)).toEqual(saved);
    expect(await settings.read()).toEqual({ settings: saved, warning: null, damaged: false });
    expect(await readdir(path.join(dir, "new"))).toEqual(["settings.json"]);
  });

  it("stores blank texts as not set", async () => {
    const settings = createSettings(file);
    await settings.write({ ...DEFAULTS, seller_postal_code: "  ", seller_city: "" });
    expect((await settings.read()).settings).toEqual(DEFAULTS);
  });

  it("reads an older file that lacks a setting and has the former currency", async () => {
    await writeFile(file, '{"seller_city": "Berlin", "default_currency": "CHF"}');
    expect(await createSettings(file).read()).toEqual({
      settings: { ...DEFAULTS, seller_city: "Berlin" },
      warning: null,
      damaged: false,
    });
  });
});
