import type { IncomingMessage } from "node:http";
import os from "node:os";
import { config } from "./config.js";

// This laptop is trusted without a PIN, so a web page open in its browser must not be able to
// borrow that trust. Only pages served by the studio itself may call the engine from here.
function ownHosts(): Set<string> {
  const hosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
  for (const list of Object.values(os.networkInterfaces())) {
    for (const net of list ?? []) if (net.family === "IPv4") hosts.add(net.address);
  }
  if ((process.env.HOST_IP || "").trim()) hosts.add(process.env.HOST_IP!.trim());
  return hosts;
}

export function isTrustedOrigin(origin: string | undefined): boolean {
  if (!origin) return true; // same-origin GETs, cameras and scripts send no Origin
  try {
    const url = new URL(origin);
    if (ownHosts().has(url.hostname)) return true;
    const extra = [config.publicBaseUrl, ...(process.env.ALLOWED_ORIGINS || "").split(",")];
    return extra.some((v) => {
      try {
        return new URL(v.trim()).origin === url.origin;
      } catch {
        return false;
      }
    });
  } catch {
    return false;
  }
}

export function originOf(headers: IncomingMessage["headers"]): string | undefined {
  return typeof headers.origin === "string" ? headers.origin : undefined;
}
