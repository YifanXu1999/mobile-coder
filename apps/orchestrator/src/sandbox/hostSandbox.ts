import fs from "node:fs/promises";
import { spawn as spawnChild, type ChildProcessWithoutNullStreams } from "node:child_process";
import { spawn, type IPty } from "node-pty";
import type { CommandResult } from "./dockerSandbox.js";

export class HostSandbox {
  private readonly activeProcesses = new Set<IPty>();
  private readonly activeChildProcesses = new Set<ChildProcessWithoutNullStreams>();

  constructor(
    private readonly workspaceHostPath: string,
    private readonly commandTimeoutMs: number
  ) {}

  async start(): Promise<void> {
    const stats = await fs.stat(this.workspaceHostPath);
    if (!stats.isDirectory()) {
      throw new Error(`Local workspace is not a directory: ${this.workspaceHostPath}`);
    }
  }

  async stop(): Promise<void> {
    for (const proc of this.activeProcesses) {
      proc.kill();
    }
    this.activeProcesses.clear();

    for (const proc of this.activeChildProcesses) {
      proc.kill("SIGTERM");
    }
    this.activeChildProcesses.clear();
  }

  async runCommand(command: string, onData?: (chunk: string) => void, timeoutMs?: number): Promise<CommandResult> {
    const effectiveTimeout = timeoutMs ?? this.commandTimeoutMs;

    return new Promise<CommandResult>((resolve, reject) => {
      let output = "";
      let settled = false;
      const proc = spawnChild("/bin/sh", ["-lc", command], {
        cwd: this.workspaceHostPath,
        env: process.env
      });
      this.activeChildProcesses.add(proc);

      const timer = setTimeout(() => {
        if (settled) {
          return;
        }
        settled = true;
        proc.kill("SIGTERM");
        this.activeChildProcesses.delete(proc);
        reject(new Error(`Command timed out after ${effectiveTimeout}ms`));
      }, effectiveTimeout);

      proc.stdout.on("data", (chunk: Buffer | string) => {
        const text = chunk.toString();
        output += text;
        if (onData) {
          onData(text);
        }
      });

      proc.stderr.on("data", (chunk: Buffer | string) => {
        const text = chunk.toString();
        output += text;
        if (onData) {
          onData(text);
        }
      });

      proc.once("error", (error) => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        this.activeChildProcesses.delete(proc);
        reject(error);
      });

      proc.once("close", (code) => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        this.activeChildProcesses.delete(proc);
        resolve({ exitCode: code ?? 1, output });
      });
    });
  }

  startStreamingCommand(command: string, onData?: (chunk: string) => void): IPty {
    const shell = process.env.SHELL && process.env.SHELL.length > 0 ? process.env.SHELL : "bash";
    const proc = spawn(shell, ["-lc", command], {
      name: "xterm-color",
      cols: 120,
      rows: 40,
      cwd: this.workspaceHostPath,
      env: process.env
    });

    this.activeProcesses.add(proc);

    if (onData) {
      proc.onData(onData);
    }

    proc.onExit(() => {
      this.activeProcesses.delete(proc);
    });

    return proc;
  }
}
