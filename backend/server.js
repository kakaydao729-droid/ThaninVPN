import express from "express";
import cors from "cors";
import si from "systeminformation";
import os from "node:os";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { Buffer } from "node:buffer";
import process from "node:process";

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
);

const DATA_DIR = path.join(ROOT, "data");
const PROFILE_FILE = path.join(DATA_DIR, "vpn-profiles.json");
const OPENVPN_CONFIG_DIR = path.join(DATA_DIR, "openvpn-profiles");
const VPNGATE_API = "https://www.vpngate.net/api/iphone/";

const app = express();
const HOST = "127.0.0.1";
const PORT = Number(process.env.PORT || 3002);

const allowedOrigins = new Set([
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://localhost:5174",
  "http://127.0.0.1:5174",
  "http://localhost:5175",
  "http://127.0.0.1:5175",
  "https://my-vpn-app-fawn.vercel.app",
  "https://appassets.androidplatform.net"
]);

const allowedProtocols = new Set([
  "WireGuard",
  "OpenVPN",
  "Shadowsocks",
  "IKEv2"
]);

app.disable("x-powered-by");

app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.has(origin)) {
      return callback(null, true);
    }
    return callback(null, false);
  },
  methods: ["GET", "POST", "DELETE"],
  allowedHeaders: ["Content-Type"]
}));

app.use(express.json({ limit: "256kb" }));

async function loadProfiles() {
  try {
    const raw = await fs.readFile(PROFILE_FILE, "utf8");
    const profiles = JSON.parse(raw);

    if (!Array.isArray(profiles)) {
      throw new Error("INVALID_PROFILE_DATABASE");
    }

    return profiles;
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

async function saveProfiles(profiles) {
  await fs.mkdir(DATA_DIR, { recursive: true });

  const temporaryFile = PROFILE_FILE + ".tmp";

  await fs.writeFile(
    temporaryFile,
    JSON.stringify(profiles, null, 2),
    { encoding: "utf8", mode: 0o600 }
  );

  await fs.rename(temporaryFile, PROFILE_FILE);
}


function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];

    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      if (row.some(value => value.length > 0)) rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }

  row.push(field);
  if (row.some(value => value.length > 0)) rows.push(row);

  const headerIndex = rows.findIndex(
    item => String(item[0] || "").replace(/^#/, "") === "HostName"
  );

  if (headerIndex < 0) {
    throw new Error("VPNGATE_CSV_HEADER_NOT_FOUND");
  }

  const headers = rows[headerIndex].map(value => value.replace(/^#/, ""));
  return rows.slice(headerIndex + 1).map(values => {
    const item = {};
    headers.forEach((key, index) => {
      item[key] = values[index] ?? "";
    });
    return item;
  });
}

async function fetchVpnGateRows() {
  const response = await fetch(VPNGATE_API, {
    headers: { "User-Agent": "ThaninVPN/1.0" },
    signal: AbortSignal.timeout(20000)
  });

  if (!response.ok) {
    throw new Error(`VPNGATE_HTTP_${response.status}`);
  }

  return parseCsv(await response.text());
}

function publicVpnGateServer(row) {
  const ip = String(row.IP || "").trim();
  const hostName = String(row.HostName || "").trim();

  if (!/^[a-zA-Z0-9.-]{1,253}$/.test(hostName)) return null;
  if (!/^(?:\d{1,3}\.){3}\d{1,3}$/.test(ip)) return null;

  const speedBps = Number(row.Speed);
  const ping = Number(row.Ping);
  const sessions = Number(row.NumVpnSessions);

  return {
    hostName,
    ip,
    country: String(row.CountryLong || "Unknown").slice(0, 80),
    countryCode: String(row.CountryShort || "").slice(0, 2),
    pingMs: Number.isFinite(ping) && ping >= 0 ? ping : null,
    speedMbps: Number.isFinite(speedBps) && speedBps >= 0
      ? Number((speedBps / 1000000).toFixed(2))
      : null,
    sessions: Number.isFinite(sessions) && sessions >= 0 ? sessions : null,
    uptime: String(row.Uptime || "").slice(0, 40),
    hasOpenVpnConfig: Boolean(row.OpenVPN_ConfigData_Base64)
  };
}


app.get("/api/vpngate/servers", async (req, res) => {
  try {
    const rows = await fetchVpnGateRows();

    const servers = rows
      .filter(row => row.OpenVPN_ConfigData_Base64)
      .map(publicVpnGateServer)
      .filter(Boolean)
      .sort((a, b) => (a.pingMs ?? Infinity) - (b.pingMs ?? Infinity))
      .slice(0, 500);

    res.json({
      success: true,
      provider: "VPN Gate",
      count: servers.length,
      fetchedAt: new Date().toISOString(),
      servers
    });
  } catch (error) {
    console.error("[VPNGATE LIST ERROR]", error.message);
    res.status(502).json({
      success: false,
      error: "VPNGATE_UNAVAILABLE"
    });
  }
});

app.post("/api/vpngate/import", async (req, res) => {
  try {
    const hostName = typeof req.body?.hostName === "string"
      ? req.body.hostName.trim()
      : "";
    const name = typeof req.body?.name === "string"
      ? req.body.name.trim()
      : "";

    if (!hostName || !/^[a-zA-Z0-9.-]{1,253}$/.test(hostName)) {
      return res.status(400).json({
        success: false,
        error: "INVALID_HOSTNAME"
      });
    }

    if (!name || name.length > 60) {
      return res.status(400).json({
        success: false,
        error: "INVALID_PROFILE_NAME"
      });
    }

    const rows = await fetchVpnGateRows();
    const row = rows.find(item => item.HostName === hostName);

    if (!row || !row.OpenVPN_ConfigData_Base64) {
      return res.status(404).json({
        success: false,
        error: "VPNGATE_PROFILE_NOT_FOUND"
      });
    }

    const encoded = String(row.OpenVPN_ConfigData_Base64).replace(/\s+/g, "");

    if (
      encoded.length < 100 ||
      encoded.length > 180000 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)
    ) {
      return res.status(400).json({
        success: false,
        error: "INVALID_OPENVPN_CONFIG_ENCODING"
      });
    }

    const config = Buffer.from(encoded, "base64").toString("utf8");

    if (
      !config.startsWith("client") &&
      !/^\s*client\s*$/m.test(config)
    ) {
      return res.status(400).json({
        success: false,
        error: "INVALID_OPENVPN_CLIENT_CONFIG"
      });
    }

    const remote = config.match(/^\s*remote\s+(\S+)\s+(\d+)(?:\s|$)/m);
    const proto = config.match(/^\s*proto\s+(\S+)/m);

    if (!remote || !proto || !/^(udp|tcp)(?:-client)?$/i.test(proto[1])) {
      return res.status(400).json({
        success: false,
        error: "OPENVPN_REMOTE_OR_PROTOCOL_MISSING"
      });
    }

    const dangerousDirective =
      /^\s*(up|down|route-up|ipchange|plugin|management|config|cd|script-security|learn-address|client-connect|client-disconnect|tls-verify)\s/m;

    if (dangerousDirective.test(config)) {
      return res.status(400).json({
        success: false,
        error: "OPENVPN_CONFIG_CONTAINS_UNSUPPORTED_DIRECTIVES"
      });
    }

    const port = Number(remote[2]);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      return res.status(400).json({
        success: false,
        error: "INVALID_OPENVPN_PORT"
      });
    }

    const server = publicVpnGateServer(row);
    if (!server) {
      return res.status(400).json({
        success: false,
        error: "INVALID_VPNGATE_SERVER"
      });
    }

    const profiles = await loadProfiles();
    const id = randomUUID();
    const configFile = `${id}.ovpn`;

    await fs.mkdir(OPENVPN_CONFIG_DIR, {
      recursive: true,
      mode: 0o700
    });

    await fs.writeFile(
      path.join(OPENVPN_CONFIG_DIR, configFile),
      config,
      { encoding: "utf8", mode: 0o600, flag: "wx" }
    );

    const profile = {
      id,
      name,
      protocol: "OpenVPN",
      endpoint: server.ip,
      port,
      country: server.country,
      hostName: server.hostName,
      state: "saved_not_connected",
      configFile,
      createdAt: new Date().toISOString()
    };

    try {
      profiles.push(profile);
      await saveProfiles(profiles);
    } catch (error) {
      await fs.unlink(path.join(OPENVPN_CONFIG_DIR, configFile)).catch(() => {});
      throw error;
    }

    const publicProfile = { ...profile };
    delete publicProfile.configFile;

    res.status(201).json({
      success: true,
      message: "OpenVPN profile imported; tunnel is not connected",
      profile: publicProfile
    });
  } catch (error) {
    console.error("[VPNGATE IMPORT ERROR]", error.message);
    res.status(502).json({
      success: false,
      error: "VPNGATE_IMPORT_FAILED"
    });
  }
});

app.get("/api/health", (req, res) => {
  res.json({
    success: true,
    service: "Thaninvpn Backend",
    status: "ready",
    timestamp: new Date().toISOString()
  });
});

app.get("/api/metrics", async (req, res) => {
  try {
    const [cpu, memory] = await Promise.all([
      si.currentLoad(),
      si.mem()
    ]);

    res.json({
      success: true,
      cpuLoadPercent: Number(cpu.currentLoad.toFixed(2)),
      ramUsedBytes: memory.used,
      ramTotalBytes: memory.total,
      ramUsedGB: Number((memory.used / 1024 ** 3).toFixed(2)),
      ramTotalGB: Number((memory.total / 1024 ** 3).toFixed(2)),
      uptimeSeconds: os.uptime(),
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error("[METRICS ERROR]", error.message);
    res.status(500).json({
      success: false,
      error: "METRICS_UNAVAILABLE"
    });
  }
});

app.get("/api/vpn/status", (req, res) => {
  res.json({
    success: true,
    state: "not_configured",
    connected: false,
    provider: null,
    tunnelActive: false,
    message: "No VPN provider configured"
  });
});

app.get("/api/vpn/profiles", async (req, res) => {
  const profiles = await loadProfiles();

  res.json({
    success: true,
    count: profiles.length,
    profiles
  });
});

app.post("/api/vpn/profiles", async (req, res) => {
  const body = req.body || {};

  const name = typeof body.name === "string"
    ? body.name.trim()
    : "";

  const protocol = body.protocol;
  const endpoint = typeof body.endpoint === "string"
    ? body.endpoint.trim()
    : "";

  const port = Number(body.port);

  if (
    !name ||
    name.length > 60 ||
    !allowedProtocols.has(protocol) ||
    !endpoint ||
    endpoint.length > 253 ||
    /\s/.test(endpoint) ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535
  ) {
    return res.status(400).json({
      success: false,
      error: "INVALID_PROFILE",
      required: ["name", "protocol", "endpoint", "port"]
    });
  }

  const profiles = await loadProfiles();

  const profile = {
    id: randomUUID(),
    name,
    protocol,
    endpoint,
    port,
    state: "saved_not_connected",
    createdAt: new Date().toISOString()
  };

  profiles.push(profile);
  await saveProfiles(profiles);

  res.status(201).json({
    success: true,
    message: "Profile saved; VPN is not connected",
    profile
  });
});

app.delete("/api/vpn/profiles/:id", async (req, res) => {
  const profiles = await loadProfiles();

  const updated = profiles.filter(
    profile => profile.id !== req.params.id
  );

  if (updated.length === profiles.length) {
    return res.status(404).json({
      success: false,
      error: "PROFILE_NOT_FOUND"
    });
  }

  await saveProfiles(updated);

  const removedProfile = profiles.find(
    profile => profile.id === req.params.id
  );

  if (
    removedProfile?.configFile &&
    path.basename(removedProfile.configFile) === removedProfile.configFile
  ) {
    await fs.unlink(
      path.join(OPENVPN_CONFIG_DIR, removedProfile.configFile)
    ).catch(() => {});
  }

  res.json({
    success: true,
    message: "Profile deleted"
  });
});

app.post("/api/vpn/connect", (req, res) => {
  res.status(501).json({
    success: false,
    state: "not_configured",
    connected: false,
    error: "VPN_ENGINE_NOT_CONFIGURED"
  });
});

app.post("/api/vpn/disconnect", (req, res) => {
  res.status(501).json({
    success: false,
    state: "not_configured",
    connected: false,
    error: "VPN_ENGINE_NOT_CONFIGURED"
  });
});

app.use((req, res) => {
  res.status(404).json({
    success: false,
    error: "NOT_FOUND"
  });
});

app.use((error, req, res, next) => {
  console.error("[API ERROR]", error.message);

  if (res.headersSent) return next(error);

  res.status(500).json({
    success: false,
    error: "INTERNAL_SERVER_ERROR"
  });
});

const server = app.listen(PORT, HOST, () => {
  console.log("Thaninvpn Backend ready");
  console.log(`Address: http://${HOST}:${PORT}`);
  console.log("VPN profiles: ENABLED");
  console.log("VPN tunnel: NOT CONFIGURED");
});

server.on("error", error => {
  console.error("[SERVER ERROR]", error.message);
  process.exitCode = 1;
});
