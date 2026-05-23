import { RefusedError } from "./claim.js";

/** The browser of this computer does one thing at a time. */
export class OneAtATime {
  private current: string | null = null;

  /** Returns how to end it. Throws while something else is going on. */
  begin(what: string): () => void {
    if (this.current) throw new RefusedError(`Listly is still ${this.current}. Finish that first.`);
    this.current = what;
    return () => {
      this.current = null;
    };
  }

  isBusy(): boolean {
    return this.current !== null;
  }
}
