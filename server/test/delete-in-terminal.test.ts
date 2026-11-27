import { beforeEach, expect, it, vi } from "vitest";
import type { Page } from "playwright";
import type { ListlyBrowser } from "../src/browser/context.js";
import { createDeletion } from "../src/deletion.js";
import { deleteInTerminal } from "../src/delete-in-terminal.js";
import { OneAtATime } from "../src/one-at-a-time.js";
import { FakeAccount, makeAd } from "./fake-account.js";
import { makeProduct, MemoryStore } from "./memory-store.js";

let account: FakeAccount;
let store: MemoryStore;
let lines: string[];
const openPage = vi.fn(async () => ({}) as Page);

beforeEach(() => {
  openPage.mockReset().mockResolvedValue({} as Page);
  store = new MemoryStore();
  store.add(makeProduct({ title: "Lamp", status: "published" }, { kleinanzeigen: { status: "published" } }));
  account = new FakeAccount([makeAd("11", "Lamp"), makeAd("22", "Chair", "reserved or paused")]);
  lines = [];
});

function run(answers: string[], { args = [] as string[], interactive = true } = {}) {
  const deletion = createDeletion({
    store,
    browser: { openPage, close: async () => {} } as unknown as ListlyBrowser,
    work: new OneAtATime(),
    events: { emit: () => {} },
    openAccount: () => account,
    pause: async () => {},
  });
  const ask = vi.fn(async () => answers.shift() ?? "");
  return deleteInTerminal({ args, interactive, deletion, ask, print: (line) => lines.push(line) });
}
const text = () => lines.join("\n");

it("prints the list, asks for the number, and shows the progress", async () => {
  expect(await run(["2"])).toBe(true);
  expect(text()).toMatch(/1\. Lamp \(online\).*Lamp/);
  expect(text()).toMatch(/2\. Chair \(reserved or paused\).*no product/);
  expect(text()).toMatch(/whole shared account/);
  expect(text()).toMatch(/1 of 2 deleted[\s\S]*2 of 2 deleted/);
  expect(account.ads).toEqual([]);
  expect(store.listing("kleinanzeigen").status).toBe("pending");
});

it.each(["", "1", "3", "yes", "2.0", "0x2"])("deletes nothing for the answer %j", async (answer) => {
  expect(await run([answer])).toBe(false);
  expect(account.removed()).toEqual([]);
  expect(text()).toMatch(/Nothing was deleted/);
});

it.each([
  [{ args: ["2"] }, /argument/],
  [{ args: ["--yes"] }, /argument/],
  [{ interactive: false }, /terminal/],
])("refuses %j before it opens the browser", async (options, reason) => {
  await expect(run(["2"], options)).rejects.toThrow(reason);
  expect(openPage).not.toHaveBeenCalled();
});

it("stops when the profile is in use", async () => {
  openPage.mockRejectedValue(new Error("Close the Listly Chrome window and try again"));
  expect(await run(["2"])).toBe(false);
  expect(text()).toContain("Close the Listly Chrome window");
  expect(account.steps).toEqual([]);
});

it("shows a changed list and asks again", async () => {
  account.before = (step) => {
    if (step === "list" && account.steps.length === 2) account.ads.push(makeAd("33", "New"));
  };
  expect(await run(["2", ""])).toBe(false);
  expect(text()).toMatch(/list changed[\s\S]*3\. New/);
  expect(account.removed()).toEqual([]);
});

it("says that there is nothing to delete without asking", async () => {
  account.ads = [];
  expect(await run(["0"])).toBe(true);
  expect(text()).toMatch(/no ads/i);
});

it("shows sold ads apart and does not count them", async () => {
  account.ads.push(makeAd("33", "Sofa", "sold"));
  expect(await run(["2"])).toBe(true);
  expect(text()).toMatch(/deletes all 2 ads/);
  expect(text()).toMatch(/Listly cannot delete these, remove them on Kleinanzeigen:\n- Sofa \(sold\)/);
  expect(account.ads).toHaveLength(1);
});

it("has nothing to delete when there are only sold ads", async () => {
  account.ads = [makeAd("33", "Sofa", "sold")];
  expect(await run(["1"])).toBe(true);
  expect(text()).toMatch(/nothing to delete/);
  expect(text()).toMatch(/cannot delete these[\s\S]*Sofa/);
  expect(account.removed()).toEqual([]);
});

it("clears the listing of a sold product and leaves the sale", async () => {
  store.row().status = "sold";
  expect(await run(["2"])).toBe(true);
  expect(text()).toMatch(/1\. Lamp \(online\), product "Lamp" \(sold\)/);
  expect(store.row().status).toBe("sold");
  expect(store.listing("kleinanzeigen").status).toBe("pending");
});

it("says where it stopped", async () => {
  account.sticky.add("22");
  expect(await run(["2"])).toBe(false);
  expect(text()).toMatch(/Stopped at "Chair".*by hand/);
});
