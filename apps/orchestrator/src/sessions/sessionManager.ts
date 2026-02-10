import fs from "node:fs/promises";
import path from "node:path";
import Docker from "dockerode";
import { v4 as uuidv4 } from "uuid";
import type { Logger } from "pino";
import { buildFileTree } from "../fs/tree.js";
import { validateCommandSafety } from "../security/commandPolicy.js";
import { DockerSandbox } from "../sandbox/dockerSandbox.js";
import { HostSandbox } from "../sandbox/hostSandbox.js";
import type { SessionStatus } from "../types/protocol.js";
import { resolveSafePath } from "../utils/pathGuard.js";

type SessionSandbox = DockerSandbox | HostSandbox;

export interface Session {
  id: string;
  status: SessionStatus;
  createdAt: number;
  lastActiveAt: number;
  workspaceHostPath: string;
  sandbox: SessionSandbox;
  managedWorkspace: boolean;
  previewProcess?: {
    command: string;
    port: number;
    stop: () => void;
  };
}

export interface SessionManagerOptions {
  workspacesRoot: string;
  sandboxImage: string;
  sandboxMemoryBytes: number;
  sandboxNanoCpus: number;
  sessionIdleMs: number;
  commandTimeoutMs: number;
  previewBaseDomain: string;
  resolvePreviewUrlForPort?: (port: number) => string | undefined;
  localReposRoot: string;
  enableLocalWorkspace: boolean;
}

export interface SessionEventHandlers {
  onSessionStatus: (sessionId: string, status: SessionStatus, reason?: string) => void;
  onTerminalData: (sessionId: string, chunk: string) => void;
  onTerminalExit: (sessionId: string, exitCode: number | undefined, command: string) => void;
  onFileChanged: (sessionId: string, filePath: string) => void;
  onPreviewUrl: (sessionId: string, url: string) => void;
}

export class SessionManager {
  private readonly sessions = new Map<string, Session>();
  private readonly reaperTimer: NodeJS.Timeout;

  constructor(
    private readonly docker: Docker,
    private readonly logger: Logger,
    private readonly options: SessionManagerOptions,
    private readonly handlers: SessionEventHandlers
  ) {
    this.reaperTimer = setInterval(() => {
      void this.reapIdleSessions();
    }, 60_000);
  }

  async createSession(input?: { mode?: "docker" | "local"; localWorkspacePath?: string }): Promise<Session> {
    if (input?.mode === "local") {
      return this.createLocalSession(input.localWorkspacePath ?? "");
    }

    return this.createDockerSession();
  }

  private async createDockerSession(): Promise<Session> {
    const id = uuidv4();
    const now = Date.now();
    const workspaceHostPath = path.join(this.options.workspacesRoot, id);

    const session: Session = {
      id,
      status: "starting",
      createdAt: now,
      lastActiveAt: now,
      workspaceHostPath,
      managedWorkspace: true,
      sandbox: new DockerSandbox(this.docker, {
        image: this.options.sandboxImage,
        workspaceHostPath,
        memoryBytes: this.options.sandboxMemoryBytes,
        nanoCpus: this.options.sandboxNanoCpus,
        commandTimeoutMs: this.options.commandTimeoutMs
      })
    };

    this.sessions.set(id, session);
    this.handlers.onSessionStatus(id, "starting");

    try {
      await session.sandbox.start();
      session.status = "ready";
      this.handlers.onSessionStatus(id, "ready");
      return session;
    } catch (error) {
      session.status = "error";
      this.handlers.onSessionStatus(id, "error", (error as Error).message);
      this.sessions.delete(id);
      throw error;
    }
  }

  private async createLocalSession(localWorkspacePath: string): Promise<Session> {
    if (!this.options.enableLocalWorkspace) {
      throw new Error("Local workspace sessions are disabled");
    }

    if (!localWorkspacePath.trim()) {
      throw new Error("localWorkspacePath is required for local session mode");
    }

    const absoluteWorkspace = path.resolve(localWorkspacePath);
    if (!isPathWithinRoot(absoluteWorkspace, this.options.localReposRoot)) {
      throw new Error(`Path is outside LOCAL_REPOS_ROOT: ${absoluteWorkspace}`);
    }

    await fs.mkdir(absoluteWorkspace, { recursive: true });
    const stats = await fs.stat(absoluteWorkspace);
    if (!stats.isDirectory()) {
      throw new Error(`localWorkspacePath is not a directory: ${absoluteWorkspace}`);
    }

    const id = uuidv4();
    const now = Date.now();
    const sandbox = new HostSandbox(absoluteWorkspace, this.options.commandTimeoutMs);

    const session: Session = {
      id,
      status: "starting",
      createdAt: now,
      lastActiveAt: now,
      workspaceHostPath: absoluteWorkspace,
      managedWorkspace: false,
      sandbox
    };

    this.sessions.set(id, session);
    this.handlers.onSessionStatus(id, "starting");

    try {
      await sandbox.start();
      session.status = "ready";
      this.handlers.onSessionStatus(id, "ready");
      return session;
    } catch (error) {
      session.status = "error";
      this.handlers.onSessionStatus(id, "error", (error as Error).message);
      this.sessions.delete(id);
      throw error;
    }
  }

  async destroySession(sessionId: string, reason = "manual"): Promise<void> {
    const session = this.requireSession(sessionId);

    session.previewProcess?.stop();

    await session.sandbox.stop();
    if (session.managedWorkspace) {
      await fs.rm(session.workspaceHostPath, { recursive: true, force: true });
    }

    this.sessions.delete(sessionId);
    this.handlers.onSessionStatus(sessionId, "stopped", reason);
  }

  getSessionSnapshot(sessionId: string): Omit<Session, "sandbox" | "previewProcess" | "managedWorkspace"> {
    const session = this.requireSession(sessionId);
    return {
      id: session.id,
      status: session.status,
      createdAt: session.createdAt,
      lastActiveAt: session.lastActiveAt,
      workspaceHostPath: session.workspaceHostPath
    };
  }

  async listTree(sessionId: string, relativePath = ".") {
    const session = this.requireSession(sessionId);
    this.touch(session);
    return buildFileTree(session.workspaceHostPath, relativePath);
  }

  async readFile(sessionId: string, relativePath: string): Promise<string> {
    const session = this.requireSession(sessionId);
    this.touch(session);

    const target = resolveSafePath(session.workspaceHostPath, relativePath);
    return fs.readFile(target, "utf8");
  }

  async writeFile(sessionId: string, relativePath: string, content: string): Promise<void> {
    const session = this.requireSession(sessionId);
    this.touch(session);

    const target = resolveSafePath(session.workspaceHostPath, relativePath);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, content, "utf8");

    this.handlers.onFileChanged(sessionId, relativePath);
  }

  async listDirectory(sessionId: string, relativePath: string): Promise<string[]> {
    const session = this.requireSession(sessionId);
    this.touch(session);

    const target = resolveSafePath(session.workspaceHostPath, relativePath);
    const entries = await fs.readdir(target, { withFileTypes: true });

    return entries
      .filter((entry) => !entry.name.startsWith(".git"))
      .map((entry) => `${entry.name}${entry.isDirectory() ? "/" : ""}`)
      .sort();
  }

  async runCommand(
    sessionId: string,
    command: string,
    timeoutMs?: number,
    onData?: (chunk: string) => void
  ): Promise<{ exitCode: number; output: string }> {
    const session = this.requireSession(sessionId);
    this.touch(session);

    const safety = validateCommandSafety(command);
    if (!safety.safe) {
      throw new Error(safety.reason ?? "Command rejected by policy");
    }

    const result = await session.sandbox.runCommand(command, (chunk) => {
      this.handlers.onTerminalData(sessionId, chunk);
      if (onData) {
        onData(chunk);
      }
    }, timeoutMs);

    this.handlers.onTerminalExit(sessionId, result.exitCode, command);
    return result;
  }

  startPreview(sessionId: string, command: string, port: number): string {
    const session = this.requireSession(sessionId);
    this.touch(session);

    if (session.previewProcess) {
      try {
        session.previewProcess.stop();
      } catch (error) {
        this.logger.warn({ error, sessionId }, "Failed to stop previous preview process");
      } finally {
        session.previewProcess = undefined;
      }
    }

    let proc;
    try {
      proc = session.sandbox.startStreamingCommand(command, (chunk) => {
        this.handlers.onTerminalData(sessionId, chunk);
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown preview start failure";
      throw new Error(`Unable to start preview command: ${message}`);
    }

    proc.onExit(({ exitCode }) => {
      this.handlers.onTerminalExit(sessionId, exitCode, command);
    });

    session.previewProcess = {
      command,
      port,
      stop: () => {
        try {
          proc.kill();
        } catch {
          // Ignore kill errors from already-terminated processes.
        }
      }
    };

    const url = this.buildPreviewUrl(sessionId, port);
    this.handlers.onPreviewUrl(sessionId, url);
    return url;
  }

  async stopAllSessions(): Promise<void> {
    clearInterval(this.reaperTimer);

    await Promise.all(
      Array.from(this.sessions.keys()).map(async (sessionId) => {
        try {
          await this.destroySession(sessionId, "shutdown");
        } catch (error) {
          this.logger.error({ error, sessionId }, "Unable to destroy session during shutdown");
        }
      })
    );
  }

  private requireSession(sessionId: string): Session {
    const session = this.sessions.get(sessionId);
    if (!session) {
      throw new Error(`Session ${sessionId} not found`);
    }
    if (session.status !== "ready") {
      throw new Error(`Session ${sessionId} is not ready`);
    }
    return session;
  }

  private touch(session: Session): void {
    session.lastActiveAt = Date.now();
  }

  private async reapIdleSessions(): Promise<void> {
    const threshold = Date.now() - this.options.sessionIdleMs;

    const idleSessions = Array.from(this.sessions.values()).filter((session) => {
      return session.lastActiveAt < threshold;
    });

    for (const session of idleSessions) {
      this.logger.info({ sessionId: session.id }, "Reaping idle session");
      try {
        await this.destroySession(session.id, "idle-timeout");
      } catch (error) {
        this.logger.error({ error, sessionId: session.id }, "Failed to reap idle session");
      }
    }
  }

  private buildPreviewUrl(sessionId: string, port: number): string {
    const mappedUrl = this.options.resolvePreviewUrlForPort?.(port);
    if (mappedUrl) {
      return mappedUrl;
    }

    if (this.options.previewBaseDomain === "localhost") {
      return `http://localhost:${port}`;
    }

    if (this.options.previewBaseDomain.startsWith("http://") || this.options.previewBaseDomain.startsWith("https://")) {
      const base = this.options.previewBaseDomain.replace(/\/$/, "");
      return `${base}/${sessionId}`;
    }

    return `https://${sessionId}.${this.options.previewBaseDomain}`;
  }
}

function isPathWithinRoot(candidatePath: string, rootPath: string): boolean {
  const candidate = path.resolve(candidatePath);
  const root = path.resolve(rootPath);
  const relative = path.relative(root, candidate);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}
