import { expect, it } from "vitest";
import { findPrivateFiles } from "../private-files.js";

it.each([
  "Listly/app/.env",
  "Listly/app/.env.local",
  "Listly/app/data/settings.json",
  "Listly/app/server/data/",
  "Listly/app/browser-profiles/vinted/Cookies",
  "Listly/uploads/1.jpg",
  "Listly/app/Data/listly.db",
  "Listly\\app\\data\\photo.jpg",
  "Listly/app/storage.json",
  "Listly/app/listly.db-wal",
])("finds %s", (file) => {
  expect(findPrivateFiles(["Listly/LICENSE", file])).toEqual([file]);
});

it("accepts the files of the app", () => {
  const files = [
    "Listly/Start Listly.command",
    "Listly/app/server/dist/index.js",
    "Listly/app/frontend/dist/assets/index-data.js",
    "Listly/app/node_modules/zod/database.js",
  ];
  expect(findPrivateFiles(files)).toEqual([]);
});
