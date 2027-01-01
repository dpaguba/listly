import { useEffect, useState } from "react";

import { messageOf, readStart } from "./api";
import { App } from "./App";
import { Setup } from "./screens/Setup";
import { StorageProvider, type Storage } from "./storage";

type Shown = { screen: "nothing" } | { screen: "setup" } | { screen: "app"; storage: Storage } | { screen: "error"; text: string };

/** Decides between the first screen and the app. */
export function Start() {
  const [shown, setShown] = useState<Shown>({ screen: "nothing" });

  const ask = () =>
    readStart().then(
      (start) => setShown(start ? { screen: "app", storage: start.storage } : { screen: "setup" }),
      (error: unknown) => setShown({ screen: "error", text: messageOf(error) }),
    );
  useEffect(() => void ask(), []);

  switch (shown.screen) {
    case "nothing":
      return null;
    case "setup":
      return <Setup onDone={() => void ask()} />;
    case "error":
      return (
        <main className="container">
          <div className="empty failed" role="alert">
            <span>{shown.text}</span>
            <button onClick={() => void ask()}>Try again</button>
          </div>
        </main>
      );
    case "app":
      return (
        <StorageProvider value={shown.storage}>
          <App />
        </StorageProvider>
      );
  }
}
