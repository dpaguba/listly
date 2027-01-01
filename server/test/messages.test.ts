import { expect, it } from "vitest";
import { messageFor } from "../src/messages.js";

it.each(["ntn_abc123DEF", "secret_abc123DEF"])("never shows the Notion token %s", (token) => {
  const text = messageFor(new Error(`Bearer ${token} is not allowed`));
  expect(text).not.toContain("abc123");
  expect(text).toContain("is not allowed");
});
