import { createInterface } from "node:readline/promises";
import { RefusedError } from "./claim.js";
import type { Deletion, DeletionState } from "./deletion.js";
import { onStopSignal } from "./stop-signal.js";

export interface TerminalOptions {
  /** What was written after the command. */
  args: string[];
  /** Whether a person sits at both ends, and not a pipe. */
  interactive: boolean;
  deletion: Deletion;
  ask(question: string): Promise<string>;
  print(line: string): void;
}

/** Lets the current ad finish when the process is told to stop. Returns what tells of it. */
export function stopOnSignal(deletion: Pick<Deletion, "shutdown">, print: (line: string) => void): AbortSignal {
  const stopped = new AbortController();
  onStopSignal(() => {
    print("\nStopping. An ad that is being deleted is finished first.");
    stopped.abort();
    return deletion.shutdown();
  });
  return stopped.signal;
}

/** Ctrl+C, a closed input or the end of the process counts as no answer. */
export async function askInTerminal(question: string, stopped: AbortSignal): Promise<string> {
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  const closed = new Promise<string>((resolve) => terminal.once("close", () => resolve("")));
  try {
    return await Promise.race([terminal.question(question, { signal: stopped }).catch(() => ""), closed]);
  } finally {
    terminal.close();
  }
}

/** Shows all ads, asks for their number and deletes them. Returns whether everything is gone. */
export async function deleteInTerminal({ args, interactive, deletion, ask, print }: TerminalOptions): Promise<boolean> {
  if (args.length > 0) throw new RefusedError("This command takes no arguments. It asks for the number of ads itself.");
  if (!interactive) throw new RefusedError("This command needs a terminal in which a person can answer.");

  print("Reading the ads on Kleinanzeigen. Nothing is deleted yet.");
  await deletion.load();
  await deletion.finished();

  let state = deletion.state();
  while (state.phase === "listed") {
    const { ads } = state;
    if (ads.length === 0) {
      print("There are no ads in the Kleinanzeigen account, so there is nothing to delete.");
      return true;
    }
    printList(state, print);
    const answer = (await ask(`Type the number of ads to delete them, or press Enter to cancel: `)).trim();
    if (!/^\d+$/.test(answer) || Number(answer) !== ads.length) {
      print(answer ? "This is not the number of ads in the list. Nothing was deleted." : "Nothing was deleted.");
      return false;
    }
    await runWithProgress(deletion, ads.map(({ adId }) => adId), print);
    state = deletion.state();
  }
  return printEnd(state, print);
}

function printList({ ads, changed }: Extract<DeletionState, { phase: "listed" }>, print: (line: string) => void): void {
  print(changed ? "\nThe list changed in the meantime, so nothing was deleted. This is the new one:\n" : "");
  ads.forEach(({ title, state, product }, index) => {
    const goesWith = !product ? "no product in Listly" : `product "${product.title}"${product.status === "sold" ? ", sold, stays as it is" : ""}`;
    print(`${index + 1}. ${title} (${state}), ${goesWith}`);
  });
  print(
    `\nThis deletes all ${ads.length} ads of the whole shared account, also those that were not created with Listly.` +
      "\nIt cannot be undone. Tell the other person before you start.\n",
  );
}

async function runWithProgress(deletion: Deletion, adIds: string[], print: (line: string) => void): Promise<void> {
  const unsubscribe = deletion.subscribe((state) => {
    if (state.phase === "running" && state.deleted > 0) print(`${state.deleted} of ${state.total} deleted`);
  });
  try {
    await deletion.start(adIds.length, adIds);
    print("Deleting. Press Ctrl+C to stop before the next ad.");
    await deletion.finished();
  } finally {
    unsubscribe();
  }
}

function printEnd(state: DeletionState, print: (line: string) => void): boolean {
  if (state.phase !== "finished") {
    print((state.phase === "idle" && state.error) || "The list could not be read.");
    return false;
  }
  const { total, deleted, failed, stopped, error } = state;
  if (error) print(`${error} Nothing was deleted.`);
  if (failed) print(`Stopped at "${failed.ad.title}". ${failed.error}`);
  if (stopped) print("Stopped.");
  print(`Deleted: ${deleted.length} of ${total}.`);
  const unknown = deleted.filter(({ product }) => !product);
  if (unknown.length > 0) {
    print("No product was found for these. If one of them is in Listly, mark it as taken down there:");
    for (const { title } of unknown) print(`- ${title}`);
  }
  return !error && !failed && !stopped;
}
