import fs from "node:fs/promises";
import type { Readable } from "node:stream";
import { spawn, type IPty } from "node-pty";
import Docker, { type Container } from "dockerode";

export interface DockerSandboxOptions {
  image: string;
  workspaceHostPath: string;
  memoryBytes: number;
  nanoCpus: number;
  commandTimeoutMs: number;
}

export interface CommandResult {
  exitCode: number;
  output: string;
}

export class DockerSandbox {
  private container: Container | undefined;
  private readonly activeProcesses = new Set<IPty>();

  constructor(
    private readonly docker: Docker,
    private readonly options: DockerSandboxOptions
  ) {}

  get containerId(): string | undefined {
    return this.container?.id;
  }

  async start(): Promise<void> {
    await fs.mkdir(this.options.workspaceHostPath, { recursive: true });
    await this.ensureImage();

    const container = (await this.docker.createContainer({
      Image: this.options.image,
      Cmd: ["sleep", "infinity"],
      Tty: true,
      OpenStdin: true,
      WorkingDir: "/workspace",
      HostConfig: {
        AutoRemove: true,
        Memory: this.options.memoryBytes,
        NanoCpus: this.options.nanoCpus,
        Binds: [`${this.options.workspaceHostPath}:/workspace`]
      }
    })) as Container;

    this.container = container;
    await container.start();
  }

  async stop(): Promise<void> {
    for (const proc of this.activeProcesses) {
      proc.kill();
    }
    this.activeProcesses.clear();

    if (!this.container) {
      return;
    }

    try {
      await this.container.kill();
    } catch {
      // container can already be stopped
    }

    try {
      await this.container.remove({ force: true });
    } catch {
      // ignored because AutoRemove is enabled
    }

    this.container = undefined;
  }

  async runCommand(command: string, onData?: (chunk: string) => void, timeoutMs?: number): Promise<CommandResult> {
    const proc = this.startStreamingCommand(command, onData);
    const effectiveTimeout = timeoutMs ?? this.options.commandTimeoutMs;

    return new Promise<CommandResult>((resolve, reject) => {
      let output = "";
      let finished = false;
      let timer: ReturnType<typeof setTimeout> | null = null;

      const resetTimeout = () => {
        if (effectiveTimeout <= 0 || !Number.isFinite(effectiveTimeout)) {
          return;
        }

        if (timer) {
          clearTimeout(timer);
        }

        timer = setTimeout(() => {
          if (finished) {
            return;
          }
          finished = true;
          proc.kill();
          reject(new Error(`Command timed out after ${effectiveTimeout}ms without output`));
        }, effectiveTimeout);
      };

      resetTimeout();

      proc.onData((chunk) => {
        output += chunk;
        resetTimeout();
      });

      proc.onExit(({ exitCode }) => {
        if (finished) {
          return;
        }
        finished = true;
        if (timer) {
          clearTimeout(timer);
        }
        resolve({ exitCode, output });
      });
    });
  }

  startStreamingCommand(command: string, onData?: (chunk: string) => void): IPty {
    if (!this.container) {
      throw new Error("Sandbox is not running");
    }

    const proc = spawn(
      "docker",
      ["exec", "-i", this.container.id, "bash", "-lc", command],
      {
        name: "xterm-color",
        cols: 120,
        rows: 40,
        cwd: process.cwd(),
        env: process.env
      }
    );

    this.activeProcesses.add(proc);

    if (onData) {
      proc.onData(onData);
    }

    proc.onExit(() => {
      this.activeProcesses.delete(proc);
    });

    return proc;
  }

  private async ensureImage(): Promise<void> {
    try {
      await this.docker.getImage(this.options.image).inspect();
      return;
    } catch {
      // image is missing locally and will be pulled next
    }

    await new Promise<void>((resolve, reject) => {
      this.docker.pull(this.options.image, (pullError: Error | null, stream: Readable | undefined) => {
        if (pullError || !stream) {
          reject(pullError ?? new Error("Unable to start image pull"));
          return;
        }

        this.docker.modem.followProgress(stream, (progressError) => {
          if (progressError) {
            reject(progressError);
            return;
          }

          resolve();
        });
      });
    });
  }
}
