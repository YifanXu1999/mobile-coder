#!/usr/bin/env node

import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const requiredLocalPorts = [8787, 10001, 10002];
const recommendedHttpsPorts = [443, 8443, 10000];
const orchestratorLocalPort = readOrchestratorPort();

async function main() {
  const status = await runJsonCommand(["status", "--json"]);
  if (status.notFound) {
    printLines([
      "Tailscale CLI is not installed or not in PATH.",
      "Install it from: https://tailscale.com/download"
    ]);
    process.exit(1);
  }

  const backendState = readBackendState(status.payload);
  if (backendState !== "Running") {
    printLines([
      `Tailscale backend is not running (state: ${backendState ?? "unknown"}).`,
      "Start it with:",
      "  tailscale up"
    ]);
    process.exit(1);
  }

  const funnel = await runJsonCommand(["funnel", "status", "--json"]);
  if (funnel.notFound) {
    printLines([
      "Tailscale CLI is not installed or not in PATH.",
      "Install it from: https://tailscale.com/download"
    ]);
    process.exit(1);
  }

  if (!funnel.payload) {
    printLines([
      "Unable to read Funnel status.",
      ...(funnel.errorMessage ? [funnel.errorMessage] : []),
      "Configure funnel mappings with:"
    ]);
    for (const command of buildSetupCommands(requiredLocalPorts)) {
      console.error(`  ${command}`);
    }
    process.exit(1);
  }

  const portUrlMap = parsePortUrlMapFromFunnelStatus(funnel.payload);
  const missingPorts = requiredLocalPorts.filter((port) => !portUrlMap.has(port));
  if (missingPorts.length > 0) {
    printLines([
      `Missing required Funnel mappings for local ports: ${missingPorts.join(", ")}`,
      "Configure funnel mappings with:"
    ]);
    for (const command of buildSetupCommands(requiredLocalPorts)) {
      console.error(`  ${command}`);
    }
    process.exit(1);
  }

  const orchestratorPublicUrl = portUrlMap.get(orchestratorLocalPort);
  if (!orchestratorPublicUrl) {
    printLines([
      `No Funnel mapping found for orchestrator local port ${orchestratorLocalPort}.`,
      "Configure funnel mappings with:"
    ]);
    for (const command of buildSetupCommands(requiredLocalPorts)) {
      console.error(`  ${command}`);
    }
    process.exit(1);
  }

  const orchestratorOrigin = new URL(orchestratorPublicUrl).origin;
  console.log(`Using Funnel orchestrator URL: ${orchestratorOrigin}`);

  const child = spawn(
    "npm",
    ["run", "-w", "@thin-ide/mobile", "start", "--", "--tunnel", "--clear"],
    {
      stdio: "inherit",
      env: {
        ...process.env,
        EXPO_PUBLIC_ORCHESTRATOR_URL: orchestratorOrigin
      }
    }
  );

  child.on("exit", (code, signal) => {
    if (signal) {
      process.kill(process.pid, signal);
      return;
    }
    process.exit(code ?? 1);
  });

  child.on("error", (error) => {
    console.error(`Failed to start Expo: ${error.message}`);
    process.exit(1);
  });
}

function readOrchestratorPort() {
  const raw = (process.env.ORCHESTRATOR_PORT ?? process.env.PORT ?? "8787").trim();
  const numeric = Number(raw);
  if (!Number.isInteger(numeric) || numeric < 1 || numeric > 65535) {
    return 8787;
  }
  return numeric;
}

async function runJsonCommand(args) {
  try {
    const { stdout } = await execFileAsync("tailscale", args, {
      encoding: "utf8",
      maxBuffer: 1024 * 1024
    });

    return {
      notFound: false,
      errorMessage: null,
      payload: JSON.parse(stdout)
    };
  } catch (error) {
    const err = error;

    if (err && typeof err === "object" && "code" in err && err.code === "ENOENT") {
      return {
        notFound: true,
        errorMessage: "tailscale CLI not found",
        payload: null
      };
    }

    const stderr =
      err && typeof err === "object" && "stderr" in err && typeof err.stderr === "string"
        ? err.stderr.trim()
        : "";
    const stdout =
      err && typeof err === "object" && "stdout" in err && typeof err.stdout === "string"
        ? err.stdout.trim()
        : "";

    if (stdout) {
      try {
        return {
          notFound: false,
          errorMessage: stderr || (err instanceof Error ? err.message : "command failed"),
          payload: JSON.parse(stdout)
        };
      } catch {
        // Fall through to text error return.
      }
    }

    return {
      notFound: false,
      errorMessage: stderr || (err instanceof Error ? err.message : "command failed"),
      payload: null
    };
  }
}

function readBackendState(payload) {
  if (!payload || typeof payload !== "object") {
    return null;
  }

  return "BackendState" in payload && typeof payload.BackendState === "string"
    ? payload.BackendState
    : null;
}

function parsePortUrlMapFromFunnelStatus(payload) {
  const picked = new Map();

  if (!payload || typeof payload !== "object" || !payload.Web || typeof payload.Web !== "object") {
    return new Map();
  }

  for (const [publicHostPort, config] of Object.entries(payload.Web)) {
    if (!config || typeof config !== "object" || !config.Handlers || typeof config.Handlers !== "object") {
      continue;
    }

    for (const [routePath, handler] of Object.entries(config.Handlers)) {
      if (!handler || typeof handler !== "object" || typeof handler.Proxy !== "string") {
        continue;
      }

      const localPort = parsePortFromTarget(handler.Proxy);
      if (!localPort) {
        continue;
      }

      const publicUrl = buildPublicUrl(publicHostPort, routePath);
      if (!publicUrl) {
        continue;
      }

      const rank = routePath === "/" ? 2 : 1;
      const existing = picked.get(localPort);
      if (existing && existing.rank >= rank) {
        continue;
      }

      picked.set(localPort, { url: publicUrl, rank });
    }
  }

  const map = new Map();
  for (const [port, details] of picked.entries()) {
    map.set(port, details.url);
  }
  return map;
}

function parsePortFromTarget(target) {
  const trimmed = target.trim();
  if (!trimmed) {
    return null;
  }

  if (/^\d{1,5}$/.test(trimmed)) {
    const numeric = Number(trimmed);
    return numeric >= 1 && numeric <= 65535 ? numeric : null;
  }

  const withScheme = /^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(trimmed) ? trimmed : `http://${trimmed}`;

  try {
    const parsed = new URL(withScheme);
    if (!parsed.port) {
      return null;
    }

    const numeric = Number(parsed.port);
    return Number.isInteger(numeric) && numeric >= 1 && numeric <= 65535 ? numeric : null;
  } catch {
    const match = trimmed.match(/:(\d{1,5})(?:\/|$)/);
    if (!match) {
      return null;
    }

    const numeric = Number(match[1]);
    return Number.isInteger(numeric) && numeric >= 1 && numeric <= 65535 ? numeric : null;
  }
}

function buildPublicUrl(publicHostPort, routePath) {
  const cleanedHost = publicHostPort
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "");
  if (!cleanedHost) {
    return null;
  }

  const normalizedPath = routePath.startsWith("/") ? routePath : `/${routePath}`;

  try {
    const url = new URL(`https://${cleanedHost}`);
    url.pathname = normalizedPath;
    url.search = "";
    url.hash = "";
    return url.toString();
  } catch {
    return null;
  }
}

function buildSetupCommands(localPorts) {
  return localPorts.map((localPort, index) => {
    const httpsPort = recommendedHttpsPorts[index] ?? localPort;
    return `tailscale funnel --bg --yes --https=${httpsPort} http://127.0.0.1:${localPort}`;
  });
}

function printLines(lines) {
  for (const line of lines) {
    console.error(line);
  }
}

void main();
