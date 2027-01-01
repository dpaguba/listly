/** The text of an error as a person may see it. */
export function messageFor(error: Error): string {
  if (error.message === "fetch failed") return "Could not reach Notion. Check the internet connection.";
  // Notion can quote a photo URL, and its query is a signature that gives access.
  return error.message
    .replace(/(https?:\/\/[^\s"'`?]+)\?[^\s"'`]*/g, "$1")
    .replace(/\b(ntn|secret)_\w+/g, "$1_…");
}

/** Playwright adds its call log and colour codes below the first line. */
export function firstLine(error: Error): string {
  return messageFor(error).split("\n")[0]!.replace(/\u001b\[\d+m/g, "").trim();
}
