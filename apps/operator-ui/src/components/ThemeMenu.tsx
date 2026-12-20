import React from "react";
import { ThemePicker } from "../../../guest-web/src/studio/ThemePicker";

export const ThemeMenu: React.FC = () => (
  <details className="theme-menu">
    <summary className="small mute">สีหน้าจอ</summary>
    <div className="status-box">
      <ThemePicker />
    </div>
  </details>
);
