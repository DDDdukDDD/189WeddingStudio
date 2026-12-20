import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import type { FtpStatus } from "@backdrop/shared";
import { config, getLanIp } from "./config.js";

const IMAGE_EXT = /\.(jpe?g|png|webp)$/i;

interface FtpRuntimeState {
  server: net.Server | null;
  running: boolean;
  port: number;
  username: string;
  password: string;
  uploadsReceived: number;
  lastUploadAt: string | null;
  error: string | null;
}

const state: FtpRuntimeState = {
  server: null,
  running: false,
  port: 2121,
  username: "camera",
  password: "1234",
  uploadsReceived: 0,
  lastUploadAt: null,
  error: null,
};

export function getFtpStatus(enabled: boolean): FtpStatus {
  return {
    enabled,
    running: state.running,
    host: getLanIp(),
    port: state.port,
    username: state.username,
    password: state.password,
    uploadsReceived: state.uploadsReceived,
    lastUploadAt: state.lastUploadAt,
    error: state.error,
  };
}

export function stopFtpServer(): Promise<void> {
  return new Promise((resolve) => {
    if (!state.server) {
      state.running = false;
      resolve();
      return;
    }
    const srv = state.server;
    state.server = null;
    state.running = false;
    srv.close(() => resolve());
  });
}

export async function configureFtpServer(opts: {
  enabled: boolean;
  port: number;
  username: string;
  password: string;
}): Promise<FtpStatus> {
  state.username = opts.username || "camera";
  state.password = opts.password || "1234";

  if (!opts.enabled) {
    await stopFtpServer();
    state.port = opts.port;
    state.error = null;
    return getFtpStatus(false);
  }

  if (state.running && state.port === opts.port) {
    return getFtpStatus(true);
  }

  await stopFtpServer();
  state.port = opts.port;
  state.error = null;

  const tmpDir = path.join(config.dataDir, "ftp_tmp");
  fs.mkdirSync(tmpDir, { recursive: true });
  fs.mkdirSync(config.watchDir, { recursive: true });

  const srv = net.createServer((socket) => {
    let authed = false;
    let pendingUser = "";
    let pasvServer: net.Server | null = null;
    let dataSocket: net.Socket | null = null;
    let pendingDataWaiter: ((s: net.Socket) => void) | null = null;
    let buffer = "";

    const reply = (code: number, msg: string) => {
      if (!socket.destroyed) socket.write(`${code} ${msg}\r\n`);
    };

    const cleanupData = () => {
      if (dataSocket && !dataSocket.destroyed) dataSocket.destroy();
      dataSocket = null;
      pendingDataWaiter = null;
      if (pasvServer) {
        pasvServer.close();
        pasvServer = null;
      }
    };

    const openPassive = (epsv: boolean) => {
      cleanupData();
      const ps = net.createServer((ds) => {
        if (pendingDataWaiter) {
          const cb = pendingDataWaiter;
          pendingDataWaiter = null;
          cb(ds);
        } else {
          dataSocket = ds;
        }
      });
      pasvServer = ps;
      ps.listen(0, "0.0.0.0", () => {
        const addr = ps.address() as net.AddressInfo;
        if (epsv) {
          reply(229, `Entering Extended Passive Mode (|||${addr.port}|)`);
        } else {
          const ip = (socket.localAddress || getLanIp()).replace(/^::ffff:/, "");
          const ipParts = /^\d+\.\d+\.\d+\.\d+$/.test(ip) ? ip : getLanIp();
          const p1 = Math.floor(addr.port / 256);
          const p2 = addr.port % 256;
          reply(227, `Entering Passive Mode (${ipParts.replace(/\./g, ",")},${p1},${p2})`);
        }
      });
    };

    const getDataSocket = (): Promise<net.Socket> => {
      if (dataSocket && !dataSocket.destroyed) {
        const ds = dataSocket;
        dataSocket = null;
        return Promise.resolve(ds);
      }
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pendingDataWaiter = null;
          reject(new Error("Data connection timeout"));
        }, 10000);
        pendingDataWaiter = (ds) => {
          clearTimeout(timer);
          resolve(ds);
        };
      });
    };

    reply(220, "189 Wedding Studio Camera FTP Ready");

    socket.on("data", async (chunk) => {
      buffer += chunk.toString("utf8");
      while (buffer.includes("\n")) {
        const idx = buffer.indexOf("\n");
        const rawLine = buffer.slice(0, idx).replace(/\r$/, "").trim();
        buffer = buffer.slice(idx + 1);
        if (!rawLine) continue;

        const spaceIdx = rawLine.indexOf(" ");
        const cmd = (spaceIdx === -1 ? rawLine : rawLine.slice(0, spaceIdx)).toUpperCase();
        const arg = spaceIdx === -1 ? "" : rawLine.slice(spaceIdx + 1).trim();

        if (cmd === "USER") {
          pendingUser = arg;
          reply(331, "Username ok, need password");
        } else if (cmd === "PASS") {
          if (pendingUser === state.username && arg === state.password) {
            authed = true;
            reply(230, "Camera logged in");
          } else {
            reply(530, "Invalid username or password");
          }
        } else if (cmd === "SYST") {
          reply(215, "UNIX Type: L8");
        } else if (cmd === "FEAT") {
          socket.write("211-Features:\r\n UTF8\r\n PASV\r\n EPSV\r\n SIZE\r\n211 End\r\n");
        } else if (cmd === "OPTS") {
          reply(200, "OK");
        } else if (cmd === "NOOP") {
          reply(200, "OK");
        } else if (cmd === "QUIT") {
          reply(221, "Bye");
          cleanupData();
          socket.end();
        } else if (!authed) {
          reply(530, "Please login with USER and PASS");
        } else if (cmd === "PWD" || cmd === "XPWD") {
          reply(257, '"/" is current directory');
        } else if (cmd === "CWD" || cmd === "CDUP" || cmd === "TYPE" || cmd === "MODE" || cmd === "STRU") {
          reply(200, "OK");
        } else if (cmd === "PASV") {
          openPassive(false);
        } else if (cmd === "EPSV") {
          openPassive(true);
        } else if (cmd === "SIZE") {
          reply(550, "File not found");
        } else if (cmd === "STOR") {
          const cleanName = path
            .basename(arg)
            .replace(/[^a-zA-Z0-9._\u0E00-\u0E7F-]/g, "_");
          if (!IMAGE_EXT.test(cleanName)) {
            cleanupData();
            reply(550, "Only JPG/PNG/WEBP image uploads are accepted");
            continue;
          }
          const tmpFile = path.join(tmpDir, `${Date.now()}_${cleanName}`);
          const finalFile = path.join(config.watchDir, `${Date.now()}_${cleanName}`);
          reply(150, `Ready to receive ${cleanName}`);

          try {
            const ds = await getDataSocket();
            const ws = fs.createWriteStream(tmpFile);
            ds.pipe(ws);
            ds.on("error", () => {
              ws.destroy();
              fs.promises.unlink(tmpFile).catch(() => {});
              cleanupData();
              reply(426, "Data transfer aborted");
            });
            ws.on("finish", async () => {
              try {
                await fs.promises.rename(tmpFile, finalFile);
              } catch {
                await fs.promises.copyFile(tmpFile, finalFile);
                await fs.promises.unlink(tmpFile).catch(() => {});
              }
              state.uploadsReceived += 1;
              state.lastUploadAt = new Date().toISOString();
              cleanupData();
              reply(226, "Transfer complete");
              console.log(`[FTP] Received camera image -> ${path.basename(finalFile)}`);
            });
          } catch {
            cleanupData();
            reply(425, "Failed to open data connection");
          }
        } else {
          reply(502, `Command ${cmd} not implemented`);
        }
      }
    });

    socket.on("close", cleanupData);
    socket.on("error", cleanupData);
  });

  await new Promise<void>((resolve) => {
    srv.once("error", (err: any) => {
      state.running = false;
      state.error = err?.message || "Failed to start FTP server";
      console.error("[FTP] Server error:", state.error);
      resolve();
    });
    srv.listen(opts.port, "0.0.0.0", () => {
      state.server = srv;
      state.running = true;
      state.error = null;
      console.log(
        `[FTP] Camera FTP Hub listening on ftp://${getLanIp()}:${opts.port} (user: ${state.username})`
      );
      resolve();
    });
  });

  return getFtpStatus(true);
}
