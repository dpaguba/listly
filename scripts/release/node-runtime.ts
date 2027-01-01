import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { unpack } from "./archive.js";
import { NODE_VERSION, type Target } from "./target.js";

export async function download(url: string, sha256: string, file: string, fetchFile = fetch): Promise<void> {
  const response = await fetchFile(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  const content = Buffer.from(await response.arrayBuffer());
  const actual = createHash("sha256").update(content).digest("hex");
  if (actual !== sha256) throw new Error(`${url} has the checksum ${actual} instead of ${sha256}`);
  await writeFile(file, content);
}

/** Downloads Node.js into `dir` and answers where its program and its license are. */
export async function fetchNode({ nodeArchive }: Target, dir: string): Promise<{ binary: string; license: string }> {
  const name = `node-${NODE_VERSION}-${nodeArchive.suffix}`;
  const archive = path.join(dir, `${name}.${nodeArchive.extension}`);
  await mkdir(dir, { recursive: true });
  await download(`https://nodejs.org/dist/${NODE_VERSION}/${path.basename(archive)}`, nodeArchive.sha256, archive);
  unpack(archive, dir);
  return { binary: path.join(dir, name, nodeArchive.binary), license: path.join(dir, name, "LICENSE") };
}
