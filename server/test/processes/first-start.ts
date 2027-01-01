// Stands for src/index.ts: the same start, with a fake Notion, a fake local store and no browser window.
import { APIErrorCode } from "@notionhq/client";
import { start } from "../../src/start.js";
import { apiError, FakeNotion } from "../fake-notion.js";
import { MemoryStore } from "../memory-store.js";

await start({
  dev: false,
  openPage: async (url) => console.log(`opened ${url}`),
  connect() {
    const notion = new FakeNotion();
    const { create } = notion.api.databases;
    const { retrieve } = notion.api.dataSources;
    notion.api.databases.create = async (args) => {
      // Long enough for another request to come in between.
      await new Promise((resolve) => setTimeout(resolve, 200));
      console.log("database created");
      return create(args);
    };
    notion.api.dataSources.retrieve = async (args) => {
      if (process.env.FAKE_NOTION === "unauthorized") throw apiError(401, APIErrorCode.Unauthorized);
      console.log("columns checked");
      return retrieve(args);
    };
    return notion.api;
  },
  openLocalStore() {
    if (process.env.FAKE_STORE === "newer") throw new Error("The products were made by a newer Listly");
    console.log("store opened");
    return Object.assign(new MemoryStore(), { close: () => console.log("store closed") });
  },
});
