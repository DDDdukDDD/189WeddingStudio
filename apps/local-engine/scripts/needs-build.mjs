// Exits 1 when any source file is newer than the built apps, so START_STUDIO.bat never opens an old version.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const builds = ["packages/shared/dist/index.js", "apps/local-engine/dist/server.js", "apps/operator-ui/dist/index.html"];
const sources = [
  "packages/shared/src",
  "apps/local-engine/src",
  "apps/operator-ui/src",
  "apps/operator-ui/index.html",
  "apps/operator-ui/tailwind.config.js",
  "apps/guest-web/src/styles.css",
];

const newest = (p) => {
  const stat = fs.statSync(p);
  if (!stat.isDirectory()) return stat.mtimeMs;
  return Math.max(0, ...fs.readdirSync(p).map((name) => newest(path.join(p, name))));
};
const built = builds.map((p) => {
  const file = path.join(root, p);
  return fs.existsSync(file) ? fs.statSync(file).mtimeMs : 0;
});
process.exit(Math.max(...sources.map((p) => newest(path.join(root, p)))) > Math.min(...built) ? 1 : 0);
