import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { DataModeProvider } from "./application/DataModeContext";
import { App } from "./app/App";

// Self-hosted Inter (variable font, font-display: swap by default in
// @fontsource-variable). No third-party font CDN.
import "@fontsource-variable/inter";

import "./presentation/styles/tokens.css";
import "./presentation/styles/base.css";
import "./presentation/styles/layout.css";
import "./presentation/styles/components.css";
import "./presentation/styles/pages.css";

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <DataModeProvider>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </DataModeProvider>
  </StrictMode>,
);
