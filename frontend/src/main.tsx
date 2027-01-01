import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { Start } from "./Start";
import { applyTheme, storedTheme } from "./theme";
import { toastRegion } from "./toasts";
import "@fontsource-variable/schibsted-grotesk/wght.css";
import "./tokens.css";
import "./styles.css";

applyTheme(storedTheme());
toastRegion();

const root = document.getElementById("root");
if (!root) throw new Error("index.html has no #root");

createRoot(root).render(
  <StrictMode>
    <Start />
  </StrictMode>,
);
