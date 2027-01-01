import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

const LICENSE_FILE = /^(licen[sc]e|copying|notice|third-?party-?notices)/i;
const LINE = "=".repeat(80);

/** The licenses of all packages in one text. `folders` are their folders. */
export async function thirdPartyLicenses(folders: string[]): Promise<string> {
  const entries = new Map<string, string>();
  for (const folder of folders) {
    const { name, version, license } = JSON.parse(await readFile(path.join(folder, "package.json"), "utf8"));
    entries.set(`${name} ${version} (${license})`, await licenseText(folder));
  }
  return [...entries]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([title, text]) => `${LINE}\n${title}\n${LINE}\n\n${text.trim()}\n`)
    .join("\n");
}

async function licenseText(folder: string): Promise<string> {
  const names = (await readdir(folder)).sort();
  const isReadme = (name: string) => /^readme/i.test(name);
  const found = names.filter((name) => LICENSE_FILE.test(name));
  // The README of the image libraries lists what is compiled into them.
  const chosen = folder.includes("@img") ? [...found, ...names.filter(isReadme)] : found;
  const files = chosen.length > 0 ? chosen : names.filter(isReadme);
  const texts = await Promise.all(files.map((name) => readFile(path.join(folder, name), "utf8")));
  return texts.join("\n\n");
}
