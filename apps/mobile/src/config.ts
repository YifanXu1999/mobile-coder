import Constants from "expo-constants";

const LOCALHOST_ORCHESTRATOR_URL = "http://localhost:8787";
export const DEFAULT_WORKSPACE_PATH = "/Users/yifanxu/machine_learning/mobile-coder/workspace";

function isLocalHostname(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
}

function isTailscaleHostname(hostname: string): boolean {
  const normalized = hostname.toLowerCase();
  return normalized.endsWith(".ts.net") || normalized.endsWith(".ts.net.");
}

function readExpoExtraOrchestratorUrl(): string | null {
  const extra = Constants.expoConfig?.extra as Record<string, unknown> | undefined;
  const raw = extra?.orchestratorUrl;
  if (typeof raw !== "string") {
    return null;
  }

  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function getRawOrchestratorUrl(): string {
  return (
    readExpoExtraOrchestratorUrl() ??
    process.env.EXPO_PUBLIC_ORCHESTRATOR_URL ??
    LOCALHOST_ORCHESTRATOR_URL
  );
}

export function normalizeOrchestratorUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;

  try {
    const url = new URL(withScheme);

    if (!url.port && isLocalHostname(url.hostname)) {
      url.port = "8787";
    }

    // Tailscale Funnel public endpoints terminate on 443/8443/10000.
    if (url.port === "8787" && isTailscaleHostname(url.hostname)) {
      url.port = "";
    }

    return url.origin;
  } catch {
    return LOCALHOST_ORCHESTRATOR_URL;
  }
}

export const DEFAULT_ORCHESTRATOR_URL = LOCALHOST_ORCHESTRATOR_URL;

export function getOrchestratorUrl(): string {
  return normalizeOrchestratorUrl(getRawOrchestratorUrl());
}

export const ORCHESTRATOR_URL = getOrchestratorUrl();
