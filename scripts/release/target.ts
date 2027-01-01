export interface Target {
  /** The last part of the zip's name. */
  name: string;
  startFile: string;
  /** Node.js inside the folder `app`. */
  nodeFile: string;
  /** Node.js as nodejs.org offers it. */
  nodeArchive: { suffix: string; extension: string; binary: string; sha256: string };
}

/** From https://nodejs.org/dist/<version>/SHASUMS256.txt, the current LTS version. They are written
 * down here so that a changed download stops the build. Change all of them together. */
export const NODE_VERSION = "v24.24.0";
const SHA256 = {
  "darwin-arm64": "a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14",
  "darwin-x64": "584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272",
  "win-x64": "97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc",
};

function macos(arch: "arm64" | "x64"): Target {
  const suffix = `darwin-${arch}` as const;
  return {
    name: `macos-${arch}`,
    startFile: "Start Listly.command",
    nodeFile: "node",
    nodeArchive: { suffix, extension: "tar.gz", binary: "bin/node", sha256: SHA256[suffix] },
  };
}

const TARGETS: Record<string, Target> = {
  "darwin arm64": macos("arm64"),
  "darwin x64": macos("x64"),
  "win32 x64": {
    name: "windows-x64",
    startFile: "Start Listly.cmd",
    nodeFile: "node.exe",
    nodeArchive: { suffix: "win-x64", extension: "zip", binary: "node.exe", sha256: SHA256["win-x64"] },
  },
};

/** The native modules come from this computer, so a zip can only be built for the system it is built on. */
export function targetFor(platform: string = process.platform, arch: string = process.arch): Target {
  const target = TARGETS[`${platform} ${arch}`];
  if (!target) throw new Error(`There is no release for ${platform} ${arch}`);
  return target;
}
