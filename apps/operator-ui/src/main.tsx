import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./index.css";
// The same stylesheet as Cloud Studio, so both team screens look alike.
import "../../guest-web/src/styles.css";
import "./onsite.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
