import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { thirdPartyLicenses } from "../licenses.js";

let dir: string;
beforeEach(async () => void (dir = await mkdtemp(path.join(tmpdir(), "listly-licenses-"))));
afterEach(() => rm(dir, { recursive: true, force: true }));

async function addPackage(name: string, files: Record<string, string>): Promise<string> {
  const folder = path.join(dir, name);
  await mkdir(folder, { recursive: true });
  const manifest = { name, version: "1.2.3", license: "MIT" };
  await writeFile(path.join(folder, "package.json"), JSON.stringify(manifest));
  for (const [file, text] of Object.entries(files)) await writeFile(path.join(folder, file), text);
  return folder;
}

it("names every package once with its license and notices", async () => {
  const a = await addPackage("a", { "LICENSE.md": "license of a", "ThirdPartyNotices.txt": "notices of a", "index.js": "code" });
  const b = await addPackage("b", { license: "license of b" });
  const text = await thirdPartyLicenses([b, a, a]);
  expect(text.match(/^a 1\.2\.3 \(MIT\)$/gm)).toHaveLength(1);
  expect(text).toMatch(/license of a[\s\S]*notices of a[\s\S]*b 1\.2\.3 \(MIT\)[\s\S]*license of b/);
  expect(text).not.toContain("code");
});

it("takes the README of a package without a license file", async () => {
  const text = await thirdPartyLicenses([await addPackage("a", { "README.md": "MIT, by somebody" })]);
  expect(text).toContain("MIT, by somebody");
});
