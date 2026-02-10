import fs from "node:fs/promises";
import http from "node:http";
import cors from "cors";
import Docker from "dockerode";
import express from "express";
import pino from "pino";
import { Server as SocketServer } from "socket.io";
import { z } from "zod";
import { runAgentLoop } from "./agent/agentLoop.js";
import { createAgentProvider } from "./agent/providerFactory.js";
import { appConfig } from "./config.js";
import { inspectTailscaleFunnel, type TailscaleFunnelDiagnostics } from "./network/tailscaleFunnel.js";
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
const funnelPublicUrlByPort = new Map<number, string>();
const requiredFunnelPorts = uniqueSortedPorts([appConfig.port, ...appConfig.tailscalePreviewPorts]);
let lastFunnelWarningSignature = "";

await fs.mkdir(appConfig.workspacesRoot, { recursive: true });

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
    resolvePreviewUrlForPort: (port) => funnelPublicUrlByPort.get(port),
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

  void refreshTailscaleFunnelMappings({ logWarnings: true, logConnectCommand: true });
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
      await sessionManager.stopAllSessions();
      server.close(() => process.exit(0));
    })();
  });
}

async function buildCodexExecCommand(
  userMessage: string,
  sandboxMode: (typeof appConfig)["codexSandboxMode"]
): Promise<string> {
  await refreshTailscaleFunnelMappings({ logWarnings: false, logConnectCommand: false });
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
  const funnelHints = buildFunnelPromptHints();
  return [
    "Execution constraints:",
    "- Detached background jobs may be terminated between commands; avoid &, nohup, disown, screen, and tmux.",
    "- For previewable web output, provide one runnable foreground server command and one expected URL.",
    "- If the server port has a Tailscale Funnel public URL mapping, return that mapped public URL instead of localhost.",
    "- Keep the runnable command on its own line (shell only), without trailing prose like 'in /path'.",
    "- If binding fails, suggest a fallback command and explain it briefly.",
    ...(funnelHints.length > 0 ? ["", "Tailscale Funnel mappings:", ...funnelHints] : []),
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

async function refreshTailscaleFunnelMappings(options: {
  logWarnings: boolean;
  logConnectCommand: boolean;
}): Promise<void> {
  const diagnostics = await inspectTailscaleFunnel({
    requiredLocalPorts: requiredFunnelPorts
  });

  funnelPublicUrlByPort.clear();
  for (const [port, url] of diagnostics.portUrlMap.entries()) {
    funnelPublicUrlByPort.set(port, url);
  }

  if (options.logWarnings) {
    logFunnelWarnings(diagnostics);
  }

  if (options.logConnectCommand) {
    const orchestratorUrl = diagnostics.portUrlMap.get(appConfig.port);
    if (orchestratorUrl) {
      logger.info({ orchestratorUrl }, "Tailscale Funnel orchestrator mapping ready");
      logger.info(
        `Frontend connect command:\nEXPO_PUBLIC_ORCHESTRATOR_URL=${new URL(orchestratorUrl).origin} npm run -w @thin-ide/mobile start -- --tunnel --clear`
      );
    }
  }

  if (options.logWarnings || options.logConnectCommand) {
    logger.info(
      {
        requiredPorts: requiredFunnelPorts,
        mappedPorts: Array.from(diagnostics.portUrlMap.keys()).sort((a, b) => a - b)
      },
      "Refreshed Tailscale Funnel mappings"
    );
  }
}

function logFunnelWarnings(diagnostics: TailscaleFunnelDiagnostics): void {
  const signature = JSON.stringify({
    cliMissing: diagnostics.cliMissing,
    backendNotRunning: diagnostics.backendNotRunning,
    missingRequiredMappings: diagnostics.missingRequiredMappings,
    statusMessages: diagnostics.statusMessages
  });

  if (signature === lastFunnelWarningSignature) {
    return;
  }
  lastFunnelWarningSignature = signature;

  if (diagnostics.cliMissing) {
    logger.warn("Tailscale CLI not found. Install Tailscale from https://tailscale.com/download");
  }

  if (diagnostics.backendNotRunning) {
    logger.warn("Tailscale backend is not running. Start it with: tailscale up");
  }

  if (diagnostics.missingRequiredMappings.length > 0) {
    logger.warn(
      { missingPorts: diagnostics.missingRequiredMappings },
      "Missing required Tailscale Funnel mappings for local ports"
    );

    for (const command of diagnostics.setupCommands) {
      logger.warn({ command }, "Run this to configure Funnel mapping");
    }
  }

  for (const message of diagnostics.statusMessages) {
    logger.warn({ tailscale: message }, "Tailscale status");
  }
}

function buildFunnelPromptHints(): string[] {
  if (requiredFunnelPorts.length === 0) {
    return [];
  }

  const lines = ["- Use these local-port mappings when returning preview URLs:"];

  for (const port of requiredFunnelPorts) {
    const publicUrl = funnelPublicUrlByPort.get(port);
    if (publicUrl) {
      lines.push(`- local port ${port} => ${publicUrl}`);
    } else {
      lines.push(`- local port ${port} => no active Funnel public URL`);
    }
  }

  lines.push("- For mapped ports with active public URL, always return that public URL.");
  lines.push("- Do not return localhost/127.0.0.1 URLs when a mapped public URL is available.");
  return lines;
}

function uniqueSortedPorts(ports: number[]): number[] {
  return Array.from(
    new Set(
      ports.filter((port) => Number.isInteger(port) && port >= 1 && port <= 65535)
    )
  ).sort((a, b) => a - b);
}
