import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { ManualPage } from "../../guest-web/src/ManualPage";
import { StartPage } from "../../guest-web/src/StartPage";
import "./index.css";
// The same stylesheet as Cloud Studio, so both team screens look alike.
import "../../guest-web/src/fonts/fonts.css";
import "../../guest-web/src/styles.css";
import "./onsite.css";
import { applyTheme, readTheme } from "../../guest-web/src/lib/theme";

applyTheme(readTheme());

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {window.location.pathname.startsWith("/start") ? (
      <StartPage files={`http://${window.location.hostname}:3001/manual`} />
    ) : window.location.pathname.startsWith("/manual") ? (
      <ManualPage files={`http://${window.location.hostname}:3001/manual`} studio="/" />
    ) : (
      <App />
    )}
  </React.StrictMode>
);
