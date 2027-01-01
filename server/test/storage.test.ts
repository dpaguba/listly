import { chmod, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readStorage, writeStorage, type Storage } from "../src/storage.js";

const LOCAL: Storage = { kind: "local", user: "Alex" };
const NOTION: Storage = { kind: "notion", user: "Alex", notionToken: "ntn_fake123", dataSourceId: "440d" };

let dir: string;
let file: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "listly-storage-"));
  file = path.join(dir, "data", "storage.json");
});
afterEach(() => rm(dir, { recursive: true }));

describe("storage.json", () => {
  it("is none before the first choice", async () => {
    expect(await readStorage(file)).toBeNull();
  });

  it.each([LOCAL, NOTION])("keeps the choice %o", async (storage) => {
    await writeStorage(file, storage);
    expect(await readStorage(file)).toEqual(storage);
    expect(await readdir(path.dirname(file))).toEqual(["storage.json"]);
  });

  it.skipIf(process.platform === "win32")("is readable only for its owner, also when it replaces one that is not", async () => {
    await mkdir(path.dirname(file));
    await writeFile(file, "{}");
    await chmod(file, 0o644);
    await writeStorage(file, NOTION);
    expect((await stat(file)).mode & 0o777).toBe(0o600);
  });

  it.each([
    '{"kind":"notion","notionToken":"ntn_fake123",',
    '"ntn_fake123"',
    '{"kind":"ntn_fake123"}',
    '{"kind":"notion","user":"Alex","notionToken":"ntn_fake123"}',
    '{"kind":"notion","user":"Alex","notionToken":"ntn_fake123 x","dataSourceId":"440d"}',
    '{"kind":"local","user":" "}',
  ])("stops when it is damaged, without showing it: %s", async (content) => {
    await mkdir(path.dirname(file));
    await writeFile(file, content);
    const error: Error = await readStorage(file).then(
      () => expect.fail("accepted"),
      (reason) => reason,
    );
    expect(error.message).toContain(file);
    expect(error.message).not.toContain("fake123");
    expect(await readFile(file, "utf8")).toBe(content);
  });
});
