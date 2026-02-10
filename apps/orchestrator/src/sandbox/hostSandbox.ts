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
      let timer: ReturnType<typeof setTimeout> | null = null;
      const proc = spawnChild("/bin/sh", ["-lc", command], {
        cwd: this.workspaceHostPath,
        env: process.env
      });
      this.activeChildProcesses.add(proc);

      const resetTimeout = () => {
        if (effectiveTimeout <= 0 || !Number.isFinite(effectiveTimeout)) {
          return;
        }

        if (timer) {
          clearTimeout(timer);
        }

        timer = setTimeout(() => {
          if (settled) {
            return;
          }

          settled = true;
          proc.kill("SIGTERM");
          this.activeChildProcesses.delete(proc);
          reject(new Error(`Command timed out after ${effectiveTimeout}ms without output`));
        }, effectiveTimeout);
      };

      resetTimeout();

      proc.stdout.on("data", (chunk: Buffer | string) => {
        const text = chunk.toString();
        output += text;
        resetTimeout();
        if (onData) {
          onData(text);
        }
      });

      proc.stderr.on("data", (chunk: Buffer | string) => {
        const text = chunk.toString();
        output += text;
        resetTimeout();
        if (onData) {
          onData(text);
        }
      });

      proc.once("error", (error) => {
        if (settled) {
          return;
        }
        settled = true;
        if (timer) {
          clearTimeout(timer);
        }
        this.activeChildProcesses.delete(proc);
        reject(error);
      });

      proc.once("close", (code) => {
        if (settled) {
          return;
        }
        settled = true;
        if (timer) {
          clearTimeout(timer);
        }
        this.activeChildProcesses.delete(proc);
        resolve({ exitCode: code ?? 1, output });
      });
    });
  }

  startStreamingCommand(command: string, onData?: (chunk: string) => void): IPty {
    const shell = process.env.SHELL && process.env.SHELL.length > 0 ? process.env.SHELL : "bash";
    try {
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
    } catch {
      // Fallback when PTY allocation is blocked in restricted environments.
      const child = spawnChild("/bin/sh", ["-lc", command], {
        cwd: this.workspaceHostPath,
        env: process.env
      });
      this.activeChildProcesses.add(child);

      const proc = this.wrapChildProcessAsPty(child);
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

  private wrapChildProcessAsPty(proc: ChildProcessWithoutNullStreams): IPty {
    const dataListeners = new Set<(data: string) => void>();
    const exitListeners = new Set<(event: { exitCode: number; signal?: number }) => void>();

    const emitData = (chunk: Buffer | string) => {
      const text = chunk.toString();
      for (const listener of dataListeners) {
        listener(text);
      }
    };

    proc.stdout.on("data", emitData);
    proc.stderr.on("data", emitData);

    proc.once("close", (code, signal) => {
      this.activeChildProcesses.delete(proc);
      const payload = {
        exitCode: code ?? 1,
        signal: typeof signal === "number" ? signal : undefined
      };
      for (const listener of exitListeners) {
        listener(payload);
      }
    });

    proc.once("error", (error) => {
      const text = error instanceof Error ? error.message : String(error);
      for (const listener of dataListeners) {
        listener(text);
      }
    });

    const wrapped = {
      pid: proc.pid ?? -1,
      process: "sh",
      cols: 120,
      rows: 40,
      resize: () => {
        // no-op for child-process fallback
      },
      write: (data: string) => {
        if (proc.stdin.writable) {
          proc.stdin.write(data);
        }
      },
      kill: () => {
        if (!proc.killed) {
          proc.kill("SIGTERM");
        }
      },
      pause: () => {
        // no-op for child-process fallback
      },
      resume: () => {
        // no-op for child-process fallback
      },
      onData: (listener: (data: string) => void) => {
        dataListeners.add(listener);
        return {
          dispose: () => {
            dataListeners.delete(listener);
          }
        };
      },
      onExit: (listener: (event: { exitCode: number; signal?: number }) => void) => {
        exitListeners.add(listener);
        return {
          dispose: () => {
            exitListeners.delete(listener);
          }
        };
      }
    };

    return wrapped as unknown as IPty;
  }
}
