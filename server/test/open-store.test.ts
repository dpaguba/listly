import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, it } from "vitest";
import { openStore } from "../src/sqlite/open.js";

let dir: string;
let file: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "listly-open-"));
  file = path.join(dir, "listly.db");
});
afterEach(() => rm(dir, { recursive: true, maxRetries: 5 }));

it("opens the store", async () => {
  const store = openStore(dir);
  expect(await store.list()).toEqual([]);
  store.close();
});

it("names a damaged file in plain words and leaves it as it is", async () => {
  const content = "no database ".repeat(200);
  await writeFile(file, content);
  expect(() => openStore(dir)).toThrow(/is damaged: .*listly\.db[\s\S]*backup/);
  expect(() => openStore(dir)).not.toThrow(/not a database/);
  expect(await readFile(file, "utf8")).toBe(content);
});

it("names the file after another error of the database", () => {
  const other = new DatabaseSync(file);
  other.exec("CREATE TABLE products (id TEXT)");
  other.close();
  expect(() => openStore(dir)).toThrow(/cannot open .*listly\.db/);
});

it("keeps the message about a newer version", () => {
  const newer = new DatabaseSync(file);
  newer.exec("PRAGMA user_version = 999");
  newer.close();
  expect(() => openStore(dir)).toThrow(/newer version of Listly/);
});
