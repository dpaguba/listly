import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { download } from "../node-runtime.js";

const CONTENT = "the archive";
const SHA256 = createHash("sha256").update(CONTENT).digest("hex");
const answer = (body: string, status = 200) => (async () => new Response(body, { status })) as typeof fetch;

let dir: string;
beforeEach(async () => void (dir = await mkdtemp(path.join(tmpdir(), "listly-node-"))));
afterEach(() => rm(dir, { recursive: true, force: true }));

it("saves an archive with the expected checksum", async () => {
  const file = path.join(dir, "node.zip");
  await download("https://nodejs.org/node.zip", SHA256, file, answer(CONTENT));
  expect(await readFile(file, "utf8")).toBe(CONTENT);
});

it("leaves nothing behind when the checksum differs", async () => {
  const file = path.join(dir, "node.zip");
  await expect(download("https://nodejs.org/node.zip", SHA256, file, answer("something else"))).rejects.toThrow("checksum");
  expect(await readdir(dir)).toEqual([]);
});

it("says when the download fails", async () => {
  const file = path.join(dir, "node.zip");
  await expect(download("https://nodejs.org/node.zip", SHA256, file, answer("", 404))).rejects.toThrow("404");
});
