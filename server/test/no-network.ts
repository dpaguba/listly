// Runs before every test file: whatever a test forgets to answer, it cannot reach the real sites.
import { Server, type AddressInfo } from "node:net";
import { chromium } from "playwright";

/** Such a Chrome knows no address, not even one of this computer. */
const NO_HOSTS = "--host-resolver-rules=MAP * ~NOTFOUND";

/** Vitest loads this file, and so do the tests that open a browser: the block must also be there when
 * Vitest is started without the configuration of this folder. */
const LOADED = Symbol.for("listly.no-network");
if (!(LOADED in globalThis)) {
  Object.assign(globalThis, { [LOADED]: true });
  block();
}

function block(): void {
  const { launch, launchPersistentContext } = chromium;
  chromium.launch = (options) => launch.call(chromium, { ...options, args: [...(options?.args ?? []), NO_HOSTS] });
  chromium.launchPersistentContext = (profile, options) =>
    launchPersistentContext.call(chromium, profile, { ...options, args: [...(options?.args ?? []), NO_HOSTS] });

  /** The ports of the servers that the test itself started. */
  const ownPorts = new Set<string>();
  const { listen } = Server.prototype;
  Server.prototype.listen = function (this: Server, ...args: unknown[]) {
    this.once("listening", () => {
      const { port } = (this.address() ?? {}) as Partial<AddressInfo>;
      if (!port) return;
      ownPorts.add(String(port));
      this.once("close", () => ownPorts.delete(String(port)));
    });
    return Reflect.apply(listen, this, args);
  } as typeof listen;

  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const { hostname, port } = new URL(input instanceof Request ? input.url : input);
    if (!["127.0.0.1", "localhost"].includes(hostname) || !ownPorts.has(port)) {
      throw new Error(`Tests must not use the network: ${hostname}`);
    }
    return realFetch(input, init);
  };
}
