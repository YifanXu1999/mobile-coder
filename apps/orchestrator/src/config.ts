import path from "node:path";
import { config as loadEnv } from "dotenv";
import { z } from "zod";

loadEnv();

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(8787),
  CORS_ORIGIN: z.string().default("*"),
  SANDBOX_IMAGE: z.string().default("node:20-bookworm"),
  SANDBOX_MEMORY_MB: z.coerce.number().positive().default(512),
  SANDBOX_CPU_CORES: z.coerce.number().positive().default(0.5),
  SESSION_IDLE_MINUTES: z.coerce.number().positive().default(30),
  WORKSPACES_ROOT: z.string().default(".thin-ide/workspaces"),
  PREVIEW_BASE_DOMAIN: z.string().default("localhost"),
  AGENT_PROVIDER: z.enum(["mock", "openai", "codex_cli"]).default("mock"),
  CODEX_SANDBOX_MODE: z
    .enum(["read-only", "workspace-write", "danger-full-access"])
    .default("danger-full-access"),
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_MODEL: z.string().default("gpt-4o-mini"),
  MAX_AGENT_STEPS: z.coerce.number().int().min(1).max(20).default(8),
  COMMAND_TIMEOUT_MS: z.coerce.number().int().positive().default(120000),
  ENABLE_LOCAL_WORKSPACE: z.coerce.boolean().default(true),
  LOCAL_REPOS_ROOT: z.string().default("../.."),
  TAILSCALE_PREVIEW_PORTS: z.string().default("10001,10002")
});

const parsed = envSchema.parse(process.env);

export const appConfig = {
  port: parsed.PORT,
  corsOrigin: parsed.CORS_ORIGIN,
  sandboxImage: parsed.SANDBOX_IMAGE,
  sandboxMemoryMb: parsed.SANDBOX_MEMORY_MB,
  sandboxCpuCores: parsed.SANDBOX_CPU_CORES,
  sessionIdleMinutes: parsed.SESSION_IDLE_MINUTES,
  workspacesRoot: path.resolve(process.cwd(), parsed.WORKSPACES_ROOT),
  previewBaseDomain: parsed.PREVIEW_BASE_DOMAIN,
  agentProvider: parsed.AGENT_PROVIDER,
  codexSandboxMode: parsed.CODEX_SANDBOX_MODE,
  openAiApiKey: parsed.OPENAI_API_KEY,
  openAiModel: parsed.OPENAI_MODEL,
  maxAgentSteps: parsed.MAX_AGENT_STEPS,
  commandTimeoutMs: parsed.COMMAND_TIMEOUT_MS,
  enableLocalWorkspace: parsed.ENABLE_LOCAL_WORKSPACE,
  localReposRoot: path.resolve(process.cwd(), parsed.LOCAL_REPOS_ROOT),
  tailscalePreviewPorts: parsePortList(parsed.TAILSCALE_PREVIEW_PORTS)
};

function parsePortList(raw: string): number[] {
  const values = raw
    .split(",")
    .map((value) => value.trim())
    .filter((value) => value.length > 0);

  const unique = new Set<number>();

  for (const value of values) {
    const numeric = Number(value);
    if (!Number.isInteger(numeric) || numeric < 1 || numeric > 65535) {
      throw new Error(`Invalid TAILSCALE_PREVIEW_PORTS value: ${value}`);
    }
    unique.add(numeric);
  }

  return Array.from(unique);
}
