import { messageFor } from "./messages.js";

/** Runs `stop` at the first Ctrl+C, or when the window of the terminal is closed. The process then ends by itself, once nothing is left to do.
 * One press can arrive twice, from the terminal and from npm, and a signal without a listener would
 * end the process in the middle of its work. So the listeners stay, and later signals do nothing. */
export function onStopSignal(stop: () => Promise<void>): void {
  let stopping = false;
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.on(signal, () => {
      if (stopping) return;
      stopping = true;
      stop().catch((error: Error) => console.error(messageFor(error)));
    });
  }
}
