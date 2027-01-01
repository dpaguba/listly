// Makes the zip for the system this runs on: release/Listly-<version>-<system>.zip
import { execFileSync } from "node:child_process";
import { chmod, copyFile, cp, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { build } from "esbuild";
import { listFiles, zip } from "./archive.js";
import { thirdPartyLicenses } from "./licenses.js";
import { fetchNode } from "./node-runtime.js";
import { findPrivateFiles } from "./private-files.js";
import { writeStartFile } from "./start-file.js";
import { NODE_VERSION, targetFor } from "./target.js";

const ROOT = path.resolve(import.meta.dirname, "../..");

function npm(...args: string[]): string {
  const cli = process.env.npm_execpath;
  if (!cli) throw new Error("Start this with npm run release:build");
  return execFileSync(process.execPath, [cli, ...args], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
}

/** Folders of the packages that a workspace needs to run, relative to the repository. */
function productionPackages(workspace: string): string[] {
  return npm("ls", "--omit=dev", "--all", "--parseable", "-w", workspace)
    .split(/\r?\n/)
    .filter(Boolean)
    .map((folder) => path.relative(ROOT, folder))
    .filter((folder) => folder.includes("node_modules") && !path.basename(folder).startsWith("listly-"));
}

async function copyPackages(folders: string[], app: string): Promise<void> {
  for (const folder of folders) {
    const source = path.join(ROOT, folder);
    // A package inside another one is in the list itself, if it is needed.
    const nested = path.join(source, "node_modules");
    await cp(source, path.join(app, folder), { recursive: true, filter: (file) => file !== nested });
  }
}

async function bundleServer(app: string, version: string): Promise<void> {
  await build({
    entryPoints: [path.join(ROOT, "server/src/index.ts")],
    // As deep as the source: the server finds the folder of the app from its own place.
    outfile: path.join(app, "server/dist/index.js"),
    bundle: true,
    packages: "external",
    platform: "node",
    format: "esm",
    target: `node${NODE_VERSION.slice(1)}`,
  });
  const manifest = { name: "listly", version, private: true, type: "module", license: "AGPL-3.0-only" };
  await writeFile(path.join(app, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
}

async function writeLicenses(folder: string, packages: string[], nodeLicense: string): Promise<void> {
  await copyFile(path.join(ROOT, "LICENSE"), path.join(folder, "LICENSE"));
  const licenses = path.join(folder, "app", "licenses");
  await mkdir(licenses);
  await copyFile(nodeLicense, path.join(licenses, "Node.js.txt"));
  await copyFile(path.join(import.meta.dirname, "licenses/GPL-3.0.txt"), path.join(licenses, "GPL-3.0.txt"));
  const text = await thirdPartyLicenses(packages.map((name) => path.join(ROOT, name)));
  await writeFile(path.join(licenses, "packages.txt"), text);
}

async function main(): Promise<void> {
  const target = targetFor();
  const { version } = JSON.parse(await readFile(path.join(ROOT, "package.json"), "utf8"));
  const release = path.join(ROOT, "release");
  const file = path.join(release, `Listly-${version}-${target.name}.zip`);
  const work = await mkdtemp(path.join(tmpdir(), "listly-build-"));
  const folder = path.join(work, "Listly");
  const app = path.join(folder, "app");
  try {
    await mkdir(app, { recursive: true });
    await mkdir(release, { recursive: true });
    await rm(file, { force: true });

    npm("run", "build", "-w", "frontend");
    await cp(path.join(ROOT, "frontend/dist"), path.join(app, "frontend/dist"), { recursive: true });
    await bundleServer(app, version);

    const serverPackages = productionPackages("server");
    await copyPackages(serverPackages, app);

    const node = await fetchNode(target, path.join(work, "node"));
    await copyFile(node.binary, path.join(app, target.nodeFile));
    await chmod(path.join(app, target.nodeFile), 0o755);

    await writeLicenses(folder, [...serverPackages, ...productionPackages("frontend")], node.license);
    writeStartFile(target, folder);

    zip(file, work, "Listly");
    const found = findPrivateFiles(listFiles(file));
    if (found.length > 0) {
      await rm(file);
      throw new Error(`The zip would contain private files:\n${found.join("\n")}`);
    }
    console.log(`${file} (${Math.round((await stat(file)).size / 1e6)} MB)`);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

await main();
