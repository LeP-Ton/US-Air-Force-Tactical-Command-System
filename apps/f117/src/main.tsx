import React from "react";
import ReactDOM from "react-dom/client";
import { I18nProvider, F117App, ViewportScaler } from "@usaf/tactical/f117";
import "@usaf/tactical/styles.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <I18nProvider>
      <ViewportScaler>
        <F117App />
      </ViewportScaler>
    </I18nProvider>
  </React.StrictMode>,
);
