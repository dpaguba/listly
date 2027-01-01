import { expect, it } from "vitest";
import { targetFor } from "../target.js";

it.each([
  ["darwin", "arm64", "macos-arm64", "Start Listly.command"],
  ["darwin", "x64", "macos-x64", "Start Listly.command"],
  ["win32", "x64", "windows-x64", "Start Listly.cmd"],
])("knows %s %s", (platform, arch, name, startFile) => {
  expect(targetFor(platform, arch)).toMatchObject({ name, startFile });
});

it.each([["win32", "arm64"], ["linux", "x64"]])("refuses %s %s", (platform, arch) => {
  expect(() => targetFor(platform, arch)).toThrow(`${platform} ${arch}`);
});
