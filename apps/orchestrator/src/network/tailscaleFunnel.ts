import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const RECOMMENDED_FUNNEL_HTTPS_PORTS = [443, 8443, 10000];

export interface TailscaleFunnelDiagnostics {
  cliMissing: boolean;
  backendNotRunning: boolean;
  missingRequiredMappings: number[];
  portUrlMap: Map<number, string>;
  setupCommands: string[];
  statusMessages: string[];
}

interface CommandJsonResult {
  notFound: boolean;
  errorMessage: string | null;
  payload: unknown | null;
}

export async function inspectTailscaleFunnel(options: {
  requiredLocalPorts: number[];
}): Promise<TailscaleFunnelDiagnostics> {
  const requiredPorts = uniqueSortedPorts(options.requiredLocalPorts);
  const statusResult = await runTailscaleJsonCommand(["status", "--json"]);
  const funnelResult = await runTailscaleJsonCommand(["funnel", "status", "--json"]);

  const cliMissing = statusResult.notFound || funnelResult.notFound;
  const backendNotRunning = cliMissing ? false : detectBackendNotRunning(statusResult.payload);
  const portUrlMap = parsePortUrlMapFromFunnelStatus(funnelResult.payload);
  const missingRequiredMappings = requiredPorts.filter((port) => !portUrlMap.has(port));
  const setupCommands = buildFunnelSetupCommands(requiredPorts);

  const statusMessages = [
    ...extractStatusMessages(statusResult.payload),
    ...(statusResult.errorMessage ? [`tailscale status failed: ${statusResult.errorMessage}`] : []),
    ...(funnelResult.errorMessage ? [`tailscale funnel status failed: ${funnelResult.errorMessage}`] : [])
  ];

  return {
    cliMissing,
    backendNotRunning,
    missingRequiredMappings,
    portUrlMap,
    setupCommands,
    statusMessages
  };
}

async function runTailscaleJsonCommand(args: string[]): Promise<CommandJsonResult> {
  try {
    const { stdout } = await execFileAsync("tailscale", args, { encoding: "utf8", maxBuffer: 1024 * 1024 });
    const parsed = JSON.parse(stdout) as unknown;
    return {
      notFound: false,
      errorMessage: null,
      payload: parsed
    };
  } catch (error) {
    const err = error as NodeJS.ErrnoException & { stdout?: string; stderr?: string };

    if (err.code === "ENOENT") {
      return {
        notFound: true,
        errorMessage: "tailscale CLI not found in PATH",
        payload: null
      };
    }

    const stderr = typeof err.stderr === "string" ? err.stderr.trim() : "";
    const stdout = typeof err.stdout === "string" ? err.stdout.trim() : "";

    if (stdout) {
      try {
        const parsed = JSON.parse(stdout) as unknown;
        return {
          notFound: false,
          errorMessage: stderr || err.message || "Command failed",
          payload: parsed
        };
      } catch {
        // Ignore JSON parsing failure and return text error below.
      }
    }

    return {
      notFound: false,
      errorMessage: stderr || err.message || "Command failed",
      payload: null
    };
  }
}

function detectBackendNotRunning(payload: unknown): boolean {
  if (!payload || typeof payload !== "object") {
    return true;
  }

  const backendState = (payload as { BackendState?: unknown }).BackendState;
  return backendState !== "Running";
}

function extractStatusMessages(payload: unknown): string[] {
  if (!payload || typeof payload !== "object") {
    return [];
  }

  const health = (payload as { Health?: unknown }).Health;
  if (!Array.isArray(health)) {
    return [];
  }

  return health.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
}

function parsePortUrlMapFromFunnelStatus(payload: unknown): Map<number, string> {
  const picked = new Map<number, { url: string; rank: number }>();

  if (!payload || typeof payload !== "object") {
    return new Map();
  }

  const web = (payload as { Web?: unknown }).Web;
  if (!web || typeof web !== "object") {
    return new Map();
  }

  for (const [publicHostPort, config] of Object.entries(web as Record<string, unknown>)) {
    if (!config || typeof config !== "object") {
      continue;
    }

    const handlers = (config as { Handlers?: unknown }).Handlers;
    if (!handlers || typeof handlers !== "object") {
      continue;
    }

    for (const [routePath, handler] of Object.entries(handlers as Record<string, unknown>)) {
      if (!handler || typeof handler !== "object") {
        continue;
      }

      const proxyTarget = (handler as { Proxy?: unknown }).Proxy;
      if (typeof proxyTarget !== "string") {
        continue;
      }

      const localPort = parsePortFromTarget(proxyTarget);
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

  const result = new Map<number, string>();
  for (const [port, details] of picked.entries()) {
    result.set(port, details.url);
  }
  return result;
}

function parsePortFromTarget(target: string): number | null {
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

function buildPublicUrl(publicHostPort: string, routePath: string): string | null {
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

function buildFunnelSetupCommands(requiredPorts: number[]): string[] {
  return requiredPorts.map((localPort, index) => {
    const httpsPort = RECOMMENDED_FUNNEL_HTTPS_PORTS[index] ?? localPort;
    return `tailscale funnel --bg --yes --https=${httpsPort} http://127.0.0.1:${localPort}`;
  });
}

function uniqueSortedPorts(ports: number[]): number[] {
  return Array.from(
    new Set(
      ports.filter((port) => Number.isInteger(port) && port >= 1 && port <= 65535)
    )
  ).sort((a, b) => a - b);
}
