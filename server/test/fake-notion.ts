import { APIErrorCode, APIResponseError } from "@notionhq/client";
import { databaseProperties } from "../src/notion/schema.js";
import type { SetupApi } from "../src/setup.js";

type Json = Record<string, any>;

export function apiError(status: number, code: APIErrorCode, headers: Record<string, string> = {}, message: string = code): APIResponseError {
  return new APIResponseError({
    code,
    status,
    message,
    headers: new Headers(headers),
    rawBodyText: "",
    additional_data: undefined,
    request_id: undefined,
  });
}

const invalid = () => apiError(400, APIErrorCode.ValidationError);

/** An in-memory data source with the parts of Notion's behaviour the store relies on:
 * text chunk limit, paginated queries, signed URLs that change on every read, and
 * dates that come back cut to the minute and with an offset instead of "Z". */
export class FakeNotion {
  readonly calls: { method: string; args: Json }[] = [];
  pageSize = 100;
  /** Runs after each upload, to let "somebody else" act at that moment. */
  onUpload: () => void | Promise<void> = () => {};

  /** Column types of the database, as somebody may have changed them in Notion. */
  readonly columns: Record<string, string> = Object.fromEntries(
    Object.entries(databaseProperties()).map(([name, config]) => [name, Object.keys(config)[0]!]),
  );
  /** IDs of the data sources that exist. Null lets every ID name the one of this fake. */
  sourceIds: string[] | null = null;
  /** Databases by ID, with the IDs of their data sources. */
  readonly databases = new Map<string, string[]>();
  /** Makes the next page or database call fail once. */
  failNext: Error | null = null;

  private readonly rows = new Map<string, Json>();
  private readonly uploads = new Map<string, Buffer>();
  private counter = 0;

  readonly api = {
    pages: {
      create: async (args: Json) => {
        this.record("pages.create", args);
        return this.addRow(args.properties);
      },
      retrieve: async (args: Json) => {
        this.record("pages.retrieve", args);
        return this.read(this.row(args.page_id));
      },
      update: async (args: Json) => {
        this.record("pages.update", args);
        const row = this.row(args.page_id);
        if (args.properties) Object.assign(row.properties, this.store(args.properties, row));
        if (args.in_trash !== undefined) row.in_trash = args.in_trash;
        return this.read(row);
      },
    },
    dataSources: {
      retrieve: async (args: Json) => {
        this.record("dataSources.retrieve", args);
        if (this.sourceIds && !this.sourceIds.includes(args.data_source_id)) throw apiError(404, APIErrorCode.ObjectNotFound);
        const properties = Object.entries(this.columns).map(([name, type]) => [name, { name, type }]);
        return { object: "data_source", properties: Object.fromEntries(properties) };
      },
      query: async (args: Json) => {
        this.record("dataSources.query", args);
        const rows = [...this.rows.values()].filter((row) => !row.in_trash);
        const start = Number(args.start_cursor ?? 0);
        const end = start + this.pageSize;
        const more = end < rows.length;
        return {
          object: "list",
          results: rows.slice(start, end).map((row) => this.read(row)),
          has_more: more,
          next_cursor: more ? String(end) : null,
        };
      },
    },
    databases: {
      create: async (args: Json) => {
        this.record("databases.create", args);
        const id = `database-${++this.counter}`;
        this.databases.set(id, [`source-${this.counter}`]);
        this.sourceIds?.push(`source-${this.counter}`);
        return this.database(id);
      },
      retrieve: async (args: Json) => {
        this.record("databases.retrieve", args);
        return this.database(args.database_id);
      },
    },
    fileUploads: {
      create: async (args: Json) => {
        this.calls.push({ method: "fileUploads.create", args });
        return { id: `upload-${++this.counter}`, status: "pending" };
      },
      send: async (args: Json) => {
        this.calls.push({ method: "fileUploads.send", args });
        this.uploads.set(args.file_upload_id, Buffer.from(await args.file.data.arrayBuffer()));
        await this.onUpload();
        return { id: args.file_upload_id, status: "uploaded" };
      },
    },
  } as unknown as SetupApi;

  /** Adds a row the way a person would in Notion: only the given properties are filled. */
  addRow(properties: Json = {}, createdTime = "2026-12-01T10:00:00.000Z"): Json {
    const row: Json = {
      object: "page",
      id: `page-${++this.counter}`,
      url: "https://notion.test/page",
      created_time: createdTime,
      last_edited_time: "2026-12-02T10:00:00.000Z",
      in_trash: false,
      parent: {},
      properties: {},
    };
    for (const [name, config] of Object.entries(databaseProperties())) {
      const type = Object.keys(config)[0]!;
      row.properties[name] = { type, [type]: ["title", "rich_text", "files"].includes(type) ? [] : null };
    }
    Object.assign(row.properties, this.store(properties, row));
    this.rows.set(row.id, row);
    return this.read(row);
  }

  addPhotoByHand(pageId: string, name: string): void {
    this.row(pageId).properties.Photos.files.push({
      name,
      type: "file",
      file: { url: `https://files.test/by-hand/${encodeURIComponent(name)}` },
    });
  }

  renameColumn(pageId: string, from: string, to: string): void {
    const { properties } = this.row(pageId);
    properties[to] = properties[from];
    delete properties[from];
  }

  /** The bytes behind a photo URL handed out by the fake. */
  download(url: string): Buffer | undefined {
    return this.uploads.get(new URL(url).pathname.split("/")[1]!);
  }

  isTrashed(pageId: string): boolean {
    return this.row(pageId).in_trash;
  }

  count(method: string): number {
    return this.calls.filter((call) => call.method === method).length;
  }

  private record(method: string, args: Json): void {
    this.calls.push({ method, args });
    const error = this.failNext;
    this.failNext = null;
    if (error) throw error;
  }

  private database(id: string): Json {
    const sources = this.databases.get(id);
    if (!sources) throw apiError(404, APIErrorCode.ObjectNotFound);
    return { object: "database", id, title: [], data_sources: sources.map((source) => ({ id: source, name: "Listly" })) };
  }

  private row(id: string): Json {
    const row = this.rows.get(id);
    if (!row) throw apiError(404, APIErrorCode.ObjectNotFound);
    return row;
  }

  private read(row: Json): Json {
    const copy = structuredClone(row);
    row.signature = copy.signature = ++this.counter;
    for (const entry of copy.properties.Photos.files) {
      if (entry.type === "file") {
        entry.file.url += `?signature=${row.signature}`;
        entry.file.expiry_time = "2026-12-01T11:00:00.000Z";
      }
    }
    return copy;
  }

  private store(properties: Json, row: Json): Json {
    const stored: Json = {};
    for (const [name, value] of Object.entries(properties)) {
      if (!row.properties[name]) throw invalid();
      const type = row.properties[name].type;
      if (!(type in value)) throw invalid();
      stored[name] = { type, [type]: this.storeValue(type, value[type], row) };
    }
    return stored;
  }

  private storeValue(type: string, value: any, row: Json): unknown {
    if (value === null) return null;
    switch (type) {
      case "title":
      case "rich_text":
        return value.map((item: Json) => {
          if (item.text.content.length > 2000) throw invalid();
          return { type: "text", text: item.text, plain_text: item.text.content };
        });
      case "select":
        if (!value.name || value.name.includes(",")) throw invalid();
        return { id: value.name, name: value.name, color: "default" };
      case "date":
        return { start: value.start.replace(/:\d\d\.\d{3}Z$/, ":00.000+00:00"), end: null, time_zone: null };
      case "files":
        return value.map((entry: Json) => {
          if (entry.type === "external") return entry;
          if (entry.type === "file_upload") {
            const id = entry.file_upload.id;
            if (!this.uploads.has(id)) throw invalid();
            return { name: entry.name, type: "file", file: { url: `https://files.test/${id}/${entry.name}` } };
          }
          const [url, query] = entry.file.url.split("?");
          if (query !== `signature=${row.signature}`) throw invalid();
          return { name: entry.name, type: "file", file: { url } };
        });
      default:
        return value;
    }
  }
}
