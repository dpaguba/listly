import { APIErrorCode } from "@notionhq/client";
import { describe, expect, it } from "vitest";
import { checkSchema } from "../src/notion/check-schema.js";
import { RequestQueue } from "../src/notion/queue.js";
import { apiError, FakeNotion } from "./fake-notion.js";

const check = (notion: FakeNotion) => checkSchema({ api: notion.api, dataSourceId: "source", queue: new RequestQueue() });

describe("checkSchema", () => {
  it("accepts the database setup creates, with extra columns added by hand", async () => {
    const notion = new FakeNotion();
    notion.columns["My own column"] = "checkbox";
    await expect(check(notion)).resolves.toBeUndefined();
  });

  it("names every missing and retyped column", async () => {
    const notion = new FakeNotion();
    delete notion.columns["KA Status"];
    delete notion.columns.Photos;
    notion.columns.Price = "rich_text";
    const error: Error = await check(notion).then(
      () => expect.fail("accepted"),
      (reason) => reason,
    );
    expect(error.message).toContain('"KA Status" is missing');
    expect(error.message).toContain('"Photos" is missing');
    expect(error.message).toContain('"Price" has the type rich_text, expected number');
    expect(error.message).not.toContain("Title");
  });

  it("says what to do when the database cannot be found or the token is wrong", async () => {
    const notion = new FakeNotion();
    notion.failNext = apiError(404, APIErrorCode.ObjectNotFound);
    await expect(check(notion)).rejects.toThrow(/NOTION_DATA_SOURCE_ID.*shared/s);
    notion.failNext = apiError(401, APIErrorCode.Unauthorized);
    await expect(check(notion)).rejects.toThrow("NOTION_TOKEN");
  });
  it("takes other advice for a database that is not in .env", async () => {
    const notion = new FakeNotion();
    const advice = { token: "Copy it again.", database: "Check the link.", columns: "Then try again." };
    const checkWith = () => checkSchema({ api: notion.api, dataSourceId: "source", queue: new RequestQueue(), advice });
    notion.failNext = apiError(401, APIErrorCode.Unauthorized);
    await expect(checkWith()).rejects.toThrow("Notion does not accept the token. Copy it again.");
    notion.failNext = apiError(404, APIErrorCode.ObjectNotFound);
    await expect(checkWith()).rejects.toThrow("Notion cannot find the database. Check the link.");
    delete notion.columns.Photos;
    await expect(checkWith()).rejects.toThrow(/"Photos" is missing\nThen try again\.$/);
  });
});
