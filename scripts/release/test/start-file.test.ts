import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { startCommand, writeStartFile } from "../start-file.js";
import { targetFor } from "../target.js";

const windows = process.platform === "win32";
const mac = process.platform === "darwin";
// Any other system tests the file for macOS, which is the same for both chips.
const target = windows ? targetFor("win32", "x64") : targetFor("darwin", "arm64");
const SERVER = `
console.log(JSON.stringify({ home: process.env.LISTLY_HOME, open: process.env.LISTLY_OPEN }));
process.exitCode = Number(process.env.TEST_EXIT ?? 0);
`;

let parent: string;
let folder: string;
beforeEach(() => {
  parent = mkdtempSync(path.join(tmpdir(), "listly-start-"));
  folder = path.join(parent, "Größe d'Or & 1 (2)");
  mkdirSync(path.join(folder, "app", "server", "dist"), { recursive: true });
  writeFileSync(path.join(folder, "app", "package.json"), '{"type":"module"}');
  writeFileSync(path.join(folder, "app", "server", "dist", "index.js"), SERVER);
  const node = path.join(folder, "app", target.nodeFile);
  if (windows) copyFileSync(process.execPath, node);
  else symlinkSync(process.execPath, node);
  writeStartFile(target, folder);
});
afterEach(() => rmSync(parent, { recursive: true, force: true, maxRetries: 5 }));

function start(env: NodeJS.ProcessEnv = {}) {
  const { LISTLY_HOME, LISTLY_OPEN, NODE_OPTIONS, ...rest } = process.env;
  const { command, args, options } = startCommand(path.join(folder, target.startFile));
  const { status, stdout, stderr } = spawnSync(command, args, {
    ...options,
    env: { ...rest, ...env },
    encoding: "utf8",
    input: "\n",
  });
  const answer = stdout.split("\n").find((line) => line.startsWith("{"));
  return { status, output: stdout + stderr, seen: answer && JSON.parse(answer) };
}

it("starts the server with the person's own data folder and opens the page", () => {
  const home = windows
    ? path.join(process.env.LOCALAPPDATA!, "Listly")
    : path.join(homedir(), "Library", "Application Support", "Listly");
  expect(start()).toMatchObject({ status: 0, seen: { home, open: "1" } });
});

it("keeps values that are already set", () => {
  const home = path.join(parent, "Daten für d'Or");
  expect(start({ LISTLY_HOME: home, LISTLY_OPEN: "0" }).seen).toMatchObject({ home, open: "0" });
});

it("ignores Node.js options of the computer", () => {
  expect(start({ NODE_OPTIONS: "--no-such-option" })).toMatchObject({ status: 0, seen: { open: "1" } });
});

it("passes on that the server failed", () => {
  expect(start({ TEST_EXIT: "3" }).status).toBe(3);
});

it("explains what to do when it stands alone", () => {
  renameSync(path.join(folder, "app"), path.join(folder, "elsewhere"));
  const { status, output } = start();
  expect(status).toBe(1);
  expect(output).toMatch(windows ? /Extract All/ : /next to the folder "app"/);
});

it("is written with the line endings of its system", () => {
  const text = readFileSync(path.join(folder, target.startFile), "latin1");
  expect(text.replaceAll("\r\n", "").includes(windows ? "\n" : "\r")).toBe(false);
});

describe.runIf(mac)("the quarantine mark", () => {
  const mark = (file: string) => execFileSync("xattr", ["-w", "com.apple.quarantine", "0081;00000000;Safari;", file]);
  const isMarked = (file: string) => execFileSync("xattr", [file], { encoding: "utf8" }).includes("com.apple.quarantine");

  it("is removed from the folder app and from nothing else", () => {
    const server = path.join(folder, "app", "server", "dist", "index.js");
    const neighbour = path.join(folder, "other.txt");
    const outside = path.join(parent, "outside.txt");
    for (const file of [neighbour, outside]) writeFileSync(file, "");
    for (const file of [server, neighbour, outside]) mark(file);
    expect(start().status).toBe(0);
    expect([server, neighbour, outside].map(isMarked)).toEqual([false, true, true]);
  });

  it("stays when the start file stands alone", () => {
    const neighbour = path.join(folder, "other.txt");
    writeFileSync(neighbour, "");
    mark(neighbour);
    renameSync(path.join(folder, "app"), path.join(folder, "elsewhere"));
    start();
    expect(isMarked(neighbour)).toBe(true);
  });
});
