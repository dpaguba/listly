import { execFileSync } from "node:child_process";
import path from "node:path";

/** Both systems come with bsdtar, which also writes and reads zip. On Windows another tar may come first in PATH. */
const TAR = process.platform === "win32" ? path.join(process.env.SystemRoot!, "System32", "tar.exe") : "/usr/bin/tar";

function tar(args: string[], cwd?: string): string {
  return execFileSync(TAR, args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    // Otherwise macOS adds a hidden "._" file for every file with attributes.
    env: { ...process.env, COPYFILE_DISABLE: "1" },
  });
}

export function zip(file: string, parent: string, folder: string): void {
  tar(["--format", "zip", "-cf", file, folder], parent);
}

export function unpack(file: string, into: string): void {
  tar(["-xf", file], into);
}

export function listFiles(file: string): string[] {
  return tar(["-tf", file]).split(/\r?\n/).filter(Boolean);
}
