// Stands for scripts/delete-ka.ts: the same steps with a fake account. The answer is given at once,
// unless a person at a terminal is to give it.
import { askInTerminal, deleteInTerminal, stopOnSignal } from "../../src/delete-in-terminal.js";
import { deletion } from "./slow-deletion.js";

const stopped = stopOnSignal(deletion, console.log);
const ask = process.stdin.isTTY ? (question: string) => askInTerminal(question, stopped) : async () => "3";
const done = await deleteInTerminal({ args: [], interactive: true, deletion, ask, print: console.log });
if (!done) process.exitCode = 1;
