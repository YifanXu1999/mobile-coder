import Constants from "expo-constants";

const LOCALHOST_ORCHESTRATOR_URL = "http://localhost:8787";
export const DEFAULT_WORKSPACE_PATH = "/Users/yifanxu/machine_learning/mobile-coder/workspace";

function isLocalHostname(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
}

function isNgrokHostname(hostname: string): boolean {
  return hostname.endsWith(".ngrok-free.app") || hostname.endsWith(".ngrok.app");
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

    // ngrok public endpoints terminate on 443/80; keeping :8787 causes timeouts.
    if (url.port === "8787" && isNgrokHostname(url.hostname)) {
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
