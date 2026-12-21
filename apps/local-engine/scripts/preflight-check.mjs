import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "../../..");

const ok = (msg) => console.log(`  [OK]   ${msg}`);
const warn = (msg) => console.log(`  [WARN] ${msg}`);
const fail = (msg) => console.log(`  [FAIL] ${msg}`);

console.log("\n====================================================");
console.log("  189 Wedding Studio - Pre-Event Readiness Check");
console.log("====================================================\n");

// 1. Node version
const major = Number(process.versions.node.split(".")[0]);
if ([20, 22, 23].includes(major)) ok(`Node.js v${process.versions.node}`);
else fail(`Node.js v${process.versions.node} (need 22: https://nodejs.org/dist/v22.24.0/node-v22.24.0-x64.msi)`);

// 2. .env
const envPath = path.join(rootDir, ".env");
if (fs.existsSync(envPath)) {
  const envText = fs.readFileSync(envPath, "utf-8");
  ok(".env found");
  const hasR2 = /^R2_ENDPOINT=.+/m.test(envText) && /^R2_ACCESS_KEY_ID=.+/m.test(envText);
  if (hasR2) ok("Cloudflare R2 credentials configured");
  else warn("R2 credentials blank -> Local-Only Wi-Fi mode (100% offline capable)");
} else {
  fail(".env missing (copy .env.example to .env)");
}

// 3. Built bundles
const sharedDist = path.join(rootDir, "packages/shared/dist/index.js");
const engineDist = path.join(rootDir, "apps/local-engine/dist/server.js");
const uiDist = path.join(rootDir, "apps/operator-ui/dist/index.html");
if (fs.existsSync(sharedDist) && fs.existsSync(engineDist) && fs.existsSync(uiDist)) {
  ok("Production builds ready (shared + local-engine + operator-ui)");
} else {
  warn("Production build missing -> run: npm run build");
}

// 4. Templates
const tplRoot = path.join(rootDir, "templates");
if (fs.existsSync(tplRoot)) {
  const tpls = fs
    .readdirSync(tplRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(tplRoot, d.name, "template.json")));
  if (tpls.length > 0) ok(`Templates ready: ${tpls.map((d) => d.name).join(", ")}`);
  else fail("No templates found in templates/");
}

// 5. Disk space
try {
  const stat = fs.statfsSync(rootDir);
  const freeGb = (stat.bavail * stat.bsize) / (1024 ** 3);
  if (freeGb >= 5) ok(`Free disk space: ${freeGb.toFixed(1)} GB`);
  else if (freeGb >= 2) warn(`Free disk space getting low: ${freeGb.toFixed(1)} GB`);
  else fail(`Free disk space critically low: ${freeGb.toFixed(1)} GB`);
} catch {
  warn("Could not read free disk space");
}

// 6. Network interfaces
const nets = os.networkInterfaces();
const lanAddrs = [];
for (const [name, list] of Object.entries(nets)) {
  for (const net of list ?? []) {
    if (net.family === "IPv4" && !net.internal && !net.address.startsWith("169.254.")) {
      lanAddrs.push(`${name}: ${net.address}`);
    }
  }
}
if (lanAddrs.length > 0) ok(`Network IPv4: ${lanAddrs.join(" | ")}`);
else warn("No external LAN IPv4 detected (connect laptop to Wi-Fi/Router before event)");

// 7. Windows printers
if (process.platform === "win32") {
  try {
    const mod = await import("pdf-to-printer");
    const getPrinters = mod.getPrinters ?? mod.default?.getPrinters;
    const printers = typeof getPrinters === "function" ? await getPrinters() : [];
    if (printers.length > 0) {
      ok(`Printers detected (${printers.length}): ${printers.map((p) => p.name).join(", ")}`);
    } else {
      warn("No printers detected -> Mock Mode only");
    }
  } catch (err) {
    warn(`Could not list printers: ${err.message}`);
  }
}

console.log("\n====================================================");
console.log("  Event-Day Checklist:");
console.log("  1. Allow ports 3001 & 5173 in Windows Firewall (Private)");
console.log("  2. Turn OFF Windows Sleep & Screen Lock while plugged in");
console.log("  3. Connect camera Tether -> save JPG to runtime\\watch_in");
console.log("  4. Run Calibration Test Print from Studio Settings");
console.log("  5. Reset paper roll counter & start new session");
console.log("  6. Scan QR with BOTH iPhone and Android on venue Wi-Fi");
console.log("====================================================\n");
