import type { SpawnOptions } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Target } from "./target.js";

export function writeStartFile({ startFile }: Target, folder: string): void {
  const text = readFileSync(path.join(import.meta.dirname, "start", startFile), "utf8").replaceAll("\r\n", "\n");
  const isCmd = startFile.endsWith(".cmd");
  writeFileSync(path.join(folder, startFile), isCmd ? text.replaceAll("\n", "\r\n") : text, { mode: 0o755 });
}

/** How a program starts the file. A person double-clicks it. */
export function startCommand(file: string): { command: string; args: string[]; options: SpawnOptions } {
  if (!file.endsWith(".cmd")) return { command: file, args: [], options: {} };
  return { command: "cmd.exe", args: ["/d", "/s", "/c", `""${file}""`], options: { windowsVerbatimArguments: true } };
}
