// Starts the engine with the card fonts set, so prints match the screen however it is started.
// Usage: node scripts/run.mjs [--dev]
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.includes("--dev")
  ? [createRequire(import.meta.url).resolve("tsx/cli"), "watch", path.join(app, "src/server.ts")]
  : [path.join(app, "dist/server.js")];
const child = spawn(process.execPath, args, {
  stdio: "inherit",
  env: {
    ...process.env,
    PANGOCAIRO_BACKEND: "fontconfig",
    FONTCONFIG_FILE: path.join(app, "fonts/fonts.conf"),
  },
});
child.on("exit", (code) => process.exit(code ?? 0));
