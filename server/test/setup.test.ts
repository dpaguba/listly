import { APIErrorCode, RequestTimeoutError } from "@notionhq/client";
import { beforeEach, describe, expect, it } from "vitest";
import { createSetup, notionId, SetupError } from "../src/setup.js";
import { apiError, FakeNotion } from "./fake-notion.js";

const ID = "0123456789abcdef0123456789abcdef";
const DASHED = "01234567-89ab-cdef-0123-456789abcdef";
const TOKEN = "ntn_fake123";

let notion: FakeNotion;
let tokens: string[];
let setup: ReturnType<typeof createSetup>;
beforeEach(() => {
  notion = new FakeNotion();
  notion.sourceIds = ["source-of-alex"];
  tokens = [];
  setup = createSetup((token) => {
    tokens.push(token);
    return notion.api;
  });
});

const refusal = async (request: unknown): Promise<string> => {
  const error = await setup(request).then(
    () => expect.fail("accepted"),
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(SetupError);
  const { message } = error as SetupError;
  expect(message).not.toMatch(/fake123|—/);
  return message;
};
const newDatabase = { kind: "notion", user: "Alex", token: TOKEN, page: `https://www.notion.so/team/Listly-${ID}` };
const existing = { kind: "notion", user: "Alex", token: TOKEN, dataSourceId: DASHED };

describe("the ID in a Notion link", () => {
  it.each([
    ID,
    DASHED,
    `  ${ID}  `,
    `https://www.notion.so/${ID}`,
    `https://www.notion.so/team/My-café-page-${ID}?pvs=4`,
    `https://app.notion.com/p/team/Listly-${ID.toUpperCase()}#part`,
    `www.notion.so/Listly-${ID}/`,
    `https://www.notion.so/team/${ID}?v=ffffffffffffffffffffffffffffffff`,
    `https://www.notion.so/team/ffffffffffffffffffffffffffffffff?v=eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee&p=${ID}&pm=s`,
  ])("is found in %s", (text) => {
    expect(notionId(text)).toBe(DASHED);
  });

  it.each(["", "Listly", "https://www.notion.so/", "https://example.com/page", `${ID}0123`, TOKEN])("is missing in %s", (text) => {
    expect(notionId(text)).toBeNull();
  });
});

describe("local storage", () => {
  it("needs only a name", async () => {
    expect(await setup({ kind: "local", user: "  Alex " })).toEqual({ kind: "local", user: "Alex" });
    expect(tokens).toEqual([]);
  });
});

describe("an incomplete request", () => {
  it.each([
    [{ kind: "local", user: " " }, /name/],
    [{ kind: "local" }, /name/],
    [{ kind: "local", user: "A\nB" }, /name/],
    [{ kind: "local", user: "A".repeat(101) }, /name/],
    [{ ...newDatabase, token: "" }, /token/],
    [{ ...newDatabase, token: `${TOKEN} x` }, /token/],
    [{ ...newDatabase, page: "https://example.com" }, /link/],
    [{ ...newDatabase, page: TOKEN }, /link/],
    [{ ...existing, dataSourceId: "Listly" }, /link/],
    [{ kind: "notion", user: "Alex", token: TOKEN }, /page/],
    [{ kind: TOKEN, user: "Alex" }, /where/],
    [{ [TOKEN]: 1 }, /./],
    [null, /./],
    [[TOKEN], /./],
  ])("is refused before Notion is asked: %o", async (request, message) => {
    expect(await refusal(request)).toMatch(message);
    expect(tokens).toEqual([]);
  });
});

describe("a new Notion database", () => {
  it("is created on the page, with every column", async () => {
    const storage = await setup({ ...newDatabase, token: ` ${TOKEN} ` });
    expect(storage).toEqual({ kind: "notion", user: "Alex", notionToken: TOKEN, dataSourceId: notion.sourceIds!.at(-1) });
    expect(tokens).toEqual([TOKEN]);
    const { args } = notion.calls.find(({ method }) => method === "databases.create")!;
    expect(args.parent).toEqual({ type: "page_id", page_id: DASHED });
    expect(args.initial_data_source.properties).toHaveProperty("KA Status");
  });

  it("is used again when the choice could not be saved and the person tries once more", async () => {
    const first = await setup(newDatabase);
    expect(await setup({ ...newDatabase, user: "Sam" })).toEqual({ ...first, user: "Sam" });
    expect(notion.count("databases.create")).toBe(1);
  });

  it.each([
    [apiError(401, APIErrorCode.Unauthorized), /does not accept the token/],
    [apiError(404, APIErrorCode.ObjectNotFound), /cannot find the page.*connection/s],
    [apiError(403, APIErrorCode.RestrictedResource), /Insert content/],
    [apiError(400, APIErrorCode.ValidationError, {}, `bad ${TOKEN}`), /page/],
    [apiError(409, APIErrorCode.ConflictError, {}, `bad ${TOKEN}`), /try again/i],
    [new RequestTimeoutError(), /look.*Listly database/is],
    [new TypeError("fetch failed"), /internet/],
  ])("says what to do after %s, and can be tried again", async (error, message) => {
    notion.failNext = error;
    expect(await refusal(newDatabase)).toMatch(message);
    expect(await setup(newDatabase)).toMatchObject({ kind: "notion" });
    expect(notion.count("databases.create")).toBe(2);
  });

  it("says so when the connection may not read what it created", async () => {
    notion.api.databases.create = async () => ({ object: "database", id: "x" }) as never;
    expect(await refusal(newDatabase)).toMatch(/Read content/);
  });
});

describe("an existing Notion database", () => {
  it("can be given by the ID of its data source", async () => {
    notion.sourceIds = [DASHED];
    expect(await setup(existing)).toEqual({ kind: "notion", user: "Alex", notionToken: TOKEN, dataSourceId: DASHED });
    expect(notion.count("databases.create")).toBe(0);
  });

  it("can be given by its link", async () => {
    notion.databases.set(DASHED, ["source-of-alex"]);
    const link = `https://www.notion.so/team/${ID}?v=ffffffffffffffffffffffffffffffff`;
    expect(await setup({ ...existing, dataSourceId: link })).toMatchObject({ dataSourceId: "source-of-alex" });
  });

  it("is refused when it holds several tables", async () => {
    notion.databases.set(DASHED, ["source-of-alex", "other"]);
    expect(await refusal(existing)).toMatch(/several/);
  });

  it("is refused when it lacks a column", async () => {
    notion.sourceIds = [DASHED];
    delete notion.columns.Photos;
    const message = await refusal(existing);
    expect(message).toContain('"Photos" is missing');
    expect(message).not.toContain(".env");
  });

  it("is refused when it is not there or not shared", async () => {
    expect(await refusal(existing)).toMatch(/cannot find the database.*connection/s);
  });

  it("is refused with a wrong token", async () => {
    notion.failNext = apiError(401, APIErrorCode.Unauthorized);
    expect(await refusal(existing)).toMatch(/does not accept the token/);
  });
});
