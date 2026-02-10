import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { spawn, type ChildProcess } from "node:child_process";
import cors from "cors";
import Docker from "dockerode";
import express from "express";
import pino from "pino";
import { Server as SocketServer } from "socket.io";
import { z } from "zod";
import { runAgentLoop } from "./agent/agentLoop.js";
import { createAgentProvider } from "./agent/providerFactory.js";
import { appConfig } from "./config.js";
import { SessionManager } from "./sessions/sessionManager.js";
import { ToolExecutor } from "./tools/toolExecutor.js";
import { SOCKET_EVENTS } from "./types/protocol.js";

const logger = pino({
  transport:
    process.env.NODE_ENV === "production"
      ? undefined
      : {
          target: "pino-pretty"
        }
});

const docker = new Docker();
let ngrokProcess: ChildProcess | null = null;
let ngrokUrlLogged = false;
const PROJECT_ROOT = path.resolve(process.cwd(), "../..");
const ngrokTunnelNameByPort = new Map<number, string>();
const ngrokPublicUrlByPort = new Map<number, string>();
let ngrokConfigLoaded = false;

await fs.mkdir(appConfig.workspacesRoot, { recursive: true });
await loadNgrokConfigMappings();

const app = express();
const server = http.createServer(app);
const io = new SocketServer(server, {
  cors: {
    origin: appConfig.corsOrigin === "*" ? true : appConfig.corsOrigin.split(",")
  }
});

const sessionManager = new SessionManager(
  docker,
  logger,
  {
    workspacesRoot: appConfig.workspacesRoot,
    sandboxImage: appConfig.sandboxImage,
    sandboxMemoryBytes: appConfig.sandboxMemoryMb * 1024 * 1024,
    sandboxNanoCpus: Math.floor(appConfig.sandboxCpuCores * 1_000_000_000),
    sessionIdleMs: appConfig.sessionIdleMinutes * 60 * 1000,
    commandTimeoutMs: appConfig.commandTimeoutMs,
    previewBaseDomain: appConfig.previewBaseDomain,
    resolvePreviewUrlForPort: (port) => ngrokPublicUrlByPort.get(port),
    localReposRoot: appConfig.localReposRoot,
    enableLocalWorkspace: appConfig.enableLocalWorkspace
  },
  {
    onSessionStatus: (sessionId, status, reason) => {
      io.to(sessionRoom(sessionId)).emit(SOCKET_EVENTS.SESSION_STATUS, {
        sessionId,
        status,
        reason,
        timestamp: Date.now()
      });
    },
    onTerminalData: (sessionId, chunk) => {
      io.to(sessionRoom(sessionId)).emit(SOCKET_EVENTS.TERMINAL_DATA, {
        sessionId,
        chunk,
        timestamp: Date.now()
      });
    },
    onTerminalExit: (sessionId, exitCode, command) => {
      io.to(sessionRoom(sessionId)).emit(SOCKET_EVENTS.TERMINAL_EXIT, {
        sessionId,
        exitCode,
        command,
        timestamp: Date.now()
      });
    },
    onFileChanged: (sessionId, filePath) => {
      io.to(sessionRoom(sessionId)).emit(SOCKET_EVENTS.FILE_CHANGED, {
        sessionId,
        path: filePath,
        timestamp: Date.now()
      });
    },
    onPreviewUrl: (sessionId, url) => {
      io.to(sessionRoom(sessionId)).emit(SOCKET_EVENTS.PREVIEW_URL, {
        sessionId,
        url,
        timestamp: Date.now()
      });
    }
  }
);

const provider = createAgentProvider();
const toolExecutor = new ToolExecutor(sessionManager);

app.use(
  cors({
    origin: appConfig.corsOrigin === "*" ? true : appConfig.corsOrigin.split(",")
  })
);
app.use(express.json({ limit: "4mb" }));

app.get("/health", (_req, res) => {
  res.json({
    ok: true,
    provider: provider.providerName
  });
});

app.post("/api/sessions", async (req, res, next) => {
  try {
    const body = createSessionBodySchema.parse(req.body ?? {});
    const sessionInput =
      appConfig.agentProvider === "codex_cli"
        ? {
            mode: "local" as const,
            localWorkspacePath: body.localWorkspacePath ?? appConfig.localReposRoot
          }
        : body;
    const session = await sessionManager.createSession(sessionInput);
    res.status(201).json({
      sessionId: session.id,
      status: session.status,
      workspaceHostPath: session.workspaceHostPath
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/sessions/:sessionId", async (req, res, next) => {
  try {
    const snapshot = sessionManager.getSessionSnapshot(req.params.sessionId);
    res.json(snapshot);
  } catch (error) {
    next(error);
  }
});

app.delete("/api/sessions/:sessionId", async (req, res, next) => {
  try {
    await sessionManager.destroySession(req.params.sessionId);
    res.status(204).send();
  } catch (error) {
    next(error);
  }
});

app.get("/api/sessions/:sessionId/tree", async (req, res, next) => {
  try {
    const query = treeQuerySchema.parse(req.query);
    const tree = await sessionManager.listTree(req.params.sessionId, query.path);
    res.json(tree);
  } catch (error) {
    next(error);
  }
});

app.get("/api/sessions/:sessionId/file", async (req, res, next) => {
  try {
    const query = fileQuerySchema.parse(req.query);
    const content = await sessionManager.readFile(req.params.sessionId, query.path);
    res.json({
      path: query.path,
      content
    });
  } catch (error) {
    next(error);
  }
});

app.put("/api/sessions/:sessionId/file", async (req, res, next) => {
  try {
    const body = writeFileBodySchema.parse(req.body);
    await sessionManager.writeFile(req.params.sessionId, body.path, body.content);
    res.status(204).send();
  } catch (error) {
    next(error);
  }
});

app.post("/api/sessions/:sessionId/run", async (req, res, next) => {
  try {
    const body = runCommandSchema.parse(req.body);
    const result = await sessionManager.runCommand(req.params.sessionId, body.command);
    res.json(result);
  } catch (error) {
    next(error);
  }
});

app.post("/api/sessions/:sessionId/preview", async (req, res, next) => {
  try {
    const body = previewSchema.parse(req.body);
    const url = sessionManager.startPreview(req.params.sessionId, body.command, body.port);
    res.json({ url });
  } catch (error) {
    next(error);
  }
});

app.post("/api/sessions/:sessionId/command", async (req, res, next) => {
  try {
    const body = commandSchema.parse(req.body);
    const sessionId = req.params.sessionId;

    void executeAgentCommand(sessionId, body.message);

    res.status(202).json({
      accepted: true,
      sessionId
    });
  } catch (error) {
    next(error);
  }
});

io.on("connection", (socket) => {
  const candidateSessionId = socket.handshake.query.sessionId;

  if (typeof candidateSessionId === "string" && candidateSessionId.length > 0) {
    socket.join(sessionRoom(candidateSessionId));
  }

  socket.on("session:join", (payload: { sessionId: string }) => {
    if (!payload?.sessionId) {
      return;
    }

    socket.join(sessionRoom(payload.sessionId));
  });

  socket.on("session:command", (payload: { sessionId: string; message: string }) => {
    if (!payload?.sessionId || !payload?.message) {
      return;
    }

    void executeAgentCommand(payload.sessionId, payload.message);
  });
});

app.use((error: unknown, req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const message = error instanceof Error ? error.message : "Unexpected error";
  logger.error({ err: error, path: req.path }, "Request failed");
  res.status(400).json({
    error: message
  });
});

server.listen(appConfig.port, () => {
  logger.info(
    {
      port: appConfig.port,
      provider: provider.providerName
    },
    "Orchestrator listening"
  );

  startNgrokIfEnabled(appConfig.port);
});

async function executeAgentCommand(sessionId: string, userMessage: string): Promise<void> {
  let completed = true;
  let errorMessage: string | undefined;

  try {
    if (appConfig.agentProvider === "codex_cli") {
      const codexCommand = await buildCodexExecCommand(userMessage, appConfig.codexSandboxMode);
      let streamedAny = false;
      let lineBuffer = "";
      const emitAgentText = (content: string) => {
        io.to(sessionRoom(sessionId)).emit(SOCKET_EVENTS.AGENT_MESSAGE, {
          sessionId,
          content,
          timestamp: Date.now()
        });
      };
      const flushBufferedLines = (flushRemainder: boolean) => {
        const source = flushRemainder ? lineBuffer : lineBuffer.replace(/\n?$/, "");
        const segments = source.split("\n");
        const remainder = flushRemainder ? "" : lineBuffer.endsWith("\n") ? "" : segments.pop() ?? "";

        for (const segment of segments) {
          const text = segment.trim();
          if (!text) {
            continue;
          }

          streamedAny = true;
          emitAgentText(text);
        }

        lineBuffer = remainder;
      };

      const result = await sessionManager.runCommand(sessionId, codexCommand, undefined, (chunk) => {
        lineBuffer += stripAnsi(chunk).replace(/\r/g, "");
        if (lineBuffer.includes("\n")) {
          flushBufferedLines(false);
          return;
        }

        if (lineBuffer.length >= 240) {
          const partial = lineBuffer.trim();
          if (partial) {
            streamedAny = true;
            emitAgentText(partial);
          }
          lineBuffer = "";
        }
      });

      if (lineBuffer.trim()) {
        flushBufferedLines(true);
      }

      if (result.exitCode !== 0) {
        throw new Error(
          `codex exec failed with exit code ${result.exitCode}\n${truncateOutput(stripAnsi(result.output), 8000)}`
        );
      }

      if (!streamedAny) {
        emitAgentText(truncateOutput(stripAnsi(result.output), 24_000) || "Codex command completed.");
      }

      const tree = await sessionManager.listTree(sessionId, ".");
      io.to(sessionRoom(sessionId)).emit(SOCKET_EVENTS.FILE_TREE, {
        sessionId,
        tree,
        timestamp: Date.now()
      });
      return;
    }

    await runAgentLoop({
      sessionId,
      userMessage,
      provider,
      toolExecutor,
      maxSteps: appConfig.maxAgentSteps,
      onAgentMessage: (content) => {
        io.to(sessionRoom(sessionId)).emit(SOCKET_EVENTS.AGENT_MESSAGE, {
          sessionId,
          content,
          timestamp: Date.now()
        });
      },
      onAgentTool: (payload) => {
        io.to(sessionRoom(sessionId)).emit(SOCKET_EVENTS.AGENT_TOOL, {
          sessionId,
          ...payload,
          timestamp: Date.now()
        });
      }
    });

    const tree = await sessionManager.listTree(sessionId, ".");
    io.to(sessionRoom(sessionId)).emit(SOCKET_EVENTS.FILE_TREE, {
      sessionId,
      tree,
      timestamp: Date.now()
    });
  } catch (error) {
    completed = false;
    const message = error instanceof Error ? error.message : "Unknown command failure";
    errorMessage = message;

    io.to(sessionRoom(sessionId)).emit(SOCKET_EVENTS.ERROR, {
      sessionId,
      message,
      timestamp: Date.now()
    });

    logger.error({ err: error, sessionId }, "Agent command failed");
  } finally {
    io.to(sessionRoom(sessionId)).emit(SOCKET_EVENTS.AGENT_DONE, {
      sessionId,
      ok: completed,
      message: errorMessage,
      timestamp: Date.now()
    });
  }
}

function sessionRoom(sessionId: string): string {
  return `session:${sessionId}`;
}

const treeQuerySchema = z.object({
  path: z.string().default(".")
});

const fileQuerySchema = z.object({
  path: z.string().min(1)
});

const writeFileBodySchema = z.object({
  path: z.string().min(1),
  content: z.string()
});

const runCommandSchema = z.object({
  command: z.string().min(1)
});

const previewSchema = z.object({
  command: z.string().min(1),
  port: z.number().int().positive().default(3000)
});

const commandSchema = z.object({
  message: z.string().min(1)
});

const createSessionBodySchema = z.object({
  mode: z.enum(["docker", "local"]).optional(),
  localWorkspacePath: z.string().optional()
});

const shutdownSignals: NodeJS.Signals[] = ["SIGINT", "SIGTERM"];
for (const signal of shutdownSignals) {
  process.on(signal, () => {
    void (async () => {
      logger.info({ signal }, "Shutting down orchestrator");
      stopNgrok();
      await sessionManager.stopAllSessions();
      server.close(() => process.exit(0));
    })();
  });
}

function startNgrokIfEnabled(port: number): void {
  if ((process.env.AUTO_START_NGROK ?? "true") === "false") {
    logger.info("AUTO_START_NGROK=false, skipping ngrok auto-start");
    return;
  }

  try {
    ngrokProcess = spawn("ngrok", ["start", "--config", "./ngrok.yml", "--all", "--log=stdout"], {
      cwd: PROJECT_ROOT,
      stdio: ["ignore", "pipe", "pipe"]
    });
  } catch (error) {
    logger.warn({ err: error }, "Failed to start ngrok process");
    return;
  }

  const proc = ngrokProcess;
  if (!proc || !proc.stdout || !proc.stderr) {
    logger.warn("ngrok process missing stdio streams; skipping output parsing");
    return;
  }

  proc.on("error", (error) => {
    logger.warn({ err: error }, "ngrok failed to start");
  });

  proc.on("exit", (code, signal) => {
    logger.info({ code, signal }, "ngrok process exited");
    ngrokProcess = null;
    ngrokUrlLogged = false;
  });

  const handleNgrokOutput = (chunk: string) => {
    const text = stripAnsi(chunk).trim();
    if (!text) {
      return;
    }

    const lines = text.split("\n").map((line) => line.trim()).filter(Boolean);
    for (const line of lines) {
      if (line.includes("ERROR:")) {
        logger.warn({ ngrok: line }, "ngrok error");
      } else {
        logger.info({ ngrok: line }, "ngrok");
      }
    }
  };

  proc.stdout.on("data", (data: Buffer) => {
    handleNgrokOutput(data.toString("utf8"));
  });
  proc.stderr.on("data", (data: Buffer) => {
    handleNgrokOutput(data.toString("utf8"));
  });

  logger.info({ port, configPath: path.join(PROJECT_ROOT, "ngrok.yml") }, "Started ngrok multi-tunnel process");
  void logFrontendConnectCommandFromNgrokApi(port);
}

function stopNgrok(): void {
  if (!ngrokProcess || ngrokProcess.killed) {
    return;
  }

  ngrokProcess.kill("SIGTERM");
  ngrokProcess = null;
}

async function logFrontendConnectCommandFromNgrokApi(port: number): Promise<void> {
  const maxAttempts = 20;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    if (!ngrokProcess || ngrokProcess.killed || ngrokUrlLogged) {
      return;
    }

    try {
      const response = await fetch("http://127.0.0.1:4040/api/tunnels");
      if (response.ok) {
        const payload = (await response.json()) as {
          tunnels?: Array<{
            name?: string;
            uri?: string;
            public_url?: string;
            config?: { addr?: string };
          }>;
        };

        const tunnels = payload.tunnels ?? [];
        updateNgrokPublicUrlMapping(tunnels);
        const expectedAddr = `http://localhost:${port}`;
        const orchestratorTunnel =
          tunnels.find((tunnel) => tunnel.name === "orchestrator") ??
          tunnels.find((tunnel) => tunnel.config?.addr === expectedAddr) ??
          tunnels.find((tunnel) => tunnel.public_url?.startsWith("https://"));

        const tunnelUrl = orchestratorTunnel?.public_url;
        if (tunnelUrl) {
          ngrokUrlLogged = true;
          logger.info({ tunnelUrl }, "ngrok orchestrator tunnel ready");
          logger.info(
            `Frontend connect command:\nEXPO_PUBLIC_ORCHESTRATOR_URL=${tunnelUrl} npm run -w @thin-ide/mobile start -- --tunnel --clear`
          );
          return;
        }
      }
    } catch {
      // best-effort polling until ngrok local API is ready
    }

    await new Promise((resolve) => setTimeout(resolve, 1000));
  }

  logger.warn("Unable to detect ngrok orchestrator tunnel URL from local API");
}

async function buildCodexExecCommand(
  userMessage: string,
  sandboxMode: (typeof appConfig)["codexSandboxMode"]
): Promise<string> {
  await refreshNgrokPublicUrlsFromApi();
  const codexPrompt = buildCodexPrompt(userMessage);
  const execArgs = ["codex", "exec", "--skip-git-repo-check", "--color", "never"];

  if (sandboxMode === "danger-full-access") {
    // Full bypass prevents socket-bind failures caused by codex sandbox policy.
    execArgs.push("--dangerously-bypass-approvals-and-sandbox");
  } else {
    // Keep automated execution, then apply explicit sandbox mode.
    execArgs.push("--full-auto", "--sandbox", sandboxMode);
  }

  execArgs.push(shellEscape(codexPrompt));

  return [
    "command -v codex >/dev/null 2>&1 || { echo 'codex CLI not found in PATH'; exit 127; }",
    execArgs.join(" ")
  ].join(" && ");
}

function buildCodexPrompt(userMessage: string): string {
  const ngrokHints = buildNgrokPromptHints();
  return [
    "Execution constraints:",
    "- Detached background jobs may be terminated between commands; avoid &, nohup, disown, screen, and tmux.",
    "- For previewable web output, provide one runnable foreground server command and one expected URL.",
    "- If the server port has an ngrok public URL mapping, return that mapped public URL instead of localhost.",
    "- Keep the runnable command on its own line (shell only), without trailing prose like 'in /path'.",
    "- If binding fails, suggest a fallback command and explain it briefly.",
    ...(ngrokHints.length > 0 ? ["", "Ngrok mappings:", ...ngrokHints] : []),
    "",
    "User request:",
    userMessage
  ].join("\n");
}

function shellEscape(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

function truncateOutput(output: string, maxLength: number): string {
  if (output.length <= maxLength) {
    return output;
  }

  return `${output.slice(0, maxLength)}\n...truncated...`;
}

function stripAnsi(input: string): string {
  return input.replace(/\x1B\[[0-?]*[ -/]*[@-~]/g, "");
}

async function loadNgrokConfigMappings(): Promise<void> {
  const configPath = path.join(PROJECT_ROOT, "ngrok.yml");

  try {
    const raw = await fs.readFile(configPath, "utf8");
    parseNgrokConfigMappings(raw);
    ngrokConfigLoaded = true;
    logger.info(
      {
        configPath,
        mappedPorts: Array.from(ngrokTunnelNameByPort.keys()).sort((a, b) => a - b)
      },
      "Loaded ngrok.yml mappings"
    );
  } catch (error) {
    logger.warn({ err: error, configPath }, "Unable to load ngrok.yml mappings");
  }
}

function parseNgrokConfigMappings(raw: string): void {
  ngrokTunnelNameByPort.clear();
  const lines = raw.split(/\r?\n/);
  let inTunnels = false;
  let currentTunnelName = "";

  for (const line of lines) {
    if (!inTunnels) {
      if (/^\s*tunnels:\s*$/.test(line)) {
        inTunnels = true;
      }
      continue;
    }

    const tunnelMatch = line.match(/^\s{2}([A-Za-z0-9_-]+):\s*$/);
    if (tunnelMatch) {
      currentTunnelName = tunnelMatch[1];
      continue;
    }

    if (!currentTunnelName) {
      continue;
    }

    const addrMatch = line.match(/^\s{4}addr:\s*(.+)\s*$/);
    if (!addrMatch) {
      continue;
    }

    const port = parsePortFromNgrokAddr(addrMatch[1]);
    if (!port) {
      continue;
    }

    ngrokTunnelNameByPort.set(port, currentTunnelName);
    currentTunnelName = "";
  }
}

function parsePortFromNgrokAddr(rawAddr: string): number | null {
  const cleaned = rawAddr.trim().replace(/^["']|["']$/g, "");
  if (!cleaned) {
    return null;
  }

  if (/^\d{1,5}$/.test(cleaned)) {
    const numeric = Number(cleaned);
    return numeric >= 1 && numeric <= 65535 ? numeric : null;
  }

  const match = cleaned.match(/:(\d{1,5})(?:\/|$)/);
  if (!match) {
    return null;
  }

  const numeric = Number(match[1]);
  return numeric >= 1 && numeric <= 65535 ? numeric : null;
}

async function refreshNgrokPublicUrlsFromApi(): Promise<void> {
  if (!ngrokConfigLoaded) {
    return;
  }

  try {
    const response = await fetch("http://127.0.0.1:4040/api/tunnels");
    if (!response.ok) {
      return;
    }

    const payload = (await response.json()) as {
      tunnels?: Array<{
        name?: string;
        uri?: string;
        public_url?: string;
        config?: { addr?: string };
      }>;
    };
    updateNgrokPublicUrlMapping(payload.tunnels ?? []);
  } catch {
    // best-effort only
  }
}

function updateNgrokPublicUrlMapping(
  tunnels: Array<{
    name?: string;
    uri?: string;
    public_url?: string;
    config?: { addr?: string };
  }>
): void {
  ngrokPublicUrlByPort.clear();

  for (const tunnel of tunnels) {
    if (!tunnel.public_url) {
      continue;
    }

    const directPort = parsePortFromNgrokAddr(tunnel.config?.addr ?? "");
    if (directPort) {
      ngrokPublicUrlByPort.set(directPort, tunnel.public_url);
      continue;
    }

    const appTunnelNameFromUri = extractAppTunnelNameFromUri(tunnel.uri);
    const tunnelKey = appTunnelNameFromUri ?? tunnel.name;
    if (!tunnelKey) {
      continue;
    }

    for (const [port, tunnelName] of ngrokTunnelNameByPort.entries()) {
      if (tunnelName === tunnelKey) {
        ngrokPublicUrlByPort.set(port, tunnel.public_url);
      }
    }
  }
}

function buildNgrokPromptHints(): string[] {
  const ports = Array.from(ngrokTunnelNameByPort.keys()).sort((a, b) => a - b);
  if (ports.length === 0) {
    return [];
  }

  const lines = ["- ngrok.yml is enabled; use these mappings when returning preview URLs:"];

  for (const port of ports) {
    const tunnelName = ngrokTunnelNameByPort.get(port) ?? "unknown";
    const publicUrl = ngrokPublicUrlByPort.get(port);
    if (publicUrl) {
      lines.push(`- port ${port} (tunnel ${tunnelName}) => ${publicUrl}`);
    } else {
      lines.push(`- port ${port} (tunnel ${tunnelName}) => no active public URL`);
    }
  }

  lines.push("- For mapped ports with active public URL, always return that public URL.");
  lines.push("- Do not return localhost/127.0.0.1 URLs when a mapped public URL is available.");
  lines.push("- App tunnel lookup should use ngrok local API paths: /api/tunnels/app-****.");
  return lines;
}

function extractAppTunnelNameFromUri(uri: string | undefined): string | null {
  if (!uri) {
    return null;
  }

  const match = uri.match(/^\/api\/tunnels\/(app-[A-Za-z0-9_-]+)$/);
  return match?.[1] ?? null;
}
