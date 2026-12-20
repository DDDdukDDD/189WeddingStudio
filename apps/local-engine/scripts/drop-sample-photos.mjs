import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "../../..");
const sampleDir = path.join(rootDir, "sample_photos");
const watchDir = path.join(rootDir, "runtime", "watch_in");

fs.mkdirSync(watchDir, { recursive: true });

const files = fs.readdirSync(sampleDir).filter((f) => /\.(jpe?g|png)$/i.test(f));
if (files.length === 0) {
  console.error("No sample photos found in", sampleDir);
  process.exit(1);
}

const stamp = Date.now();
for (const file of files) {
  const src = path.join(sampleDir, file);
  const dest = path.join(watchDir, `${stamp}_${file}`);
  fs.copyFileSync(src, dest);
  console.log(`Dropped -> ${dest}`);
}
console.log("Done! Check your Operator UI at http://localhost:5173");
