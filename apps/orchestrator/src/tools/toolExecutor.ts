import { z } from "zod";
import type { ToolCall } from "../agent/types.js";
import type { SessionManager } from "../sessions/sessionManager.js";

const writeFileSchema = z.object({
  path: z.string().min(1),
  content: z.string()
});

const readFileSchema = z.object({
  path: z.string().min(1)
});

const listDirSchema = z.object({
  path: z.string().min(1).default(".")
});

const runCommandSchema = z.object({
  command: z.string().min(1)
});

export class ToolExecutor {
  constructor(private readonly sessionManager: SessionManager) {}

  async execute(sessionId: string, toolCall: ToolCall): Promise<Record<string, unknown>> {
    switch (toolCall.name) {
      case "write_file": {
        const args = writeFileSchema.parse(toolCall.arguments);
        await this.sessionManager.writeFile(sessionId, args.path, args.content);
        return {
          ok: true,
          path: args.path,
          bytes: Buffer.byteLength(args.content, "utf8")
        };
      }

      case "read_file": {
        const args = readFileSchema.parse(toolCall.arguments);
        const content = await this.sessionManager.readFile(sessionId, args.path);
        return {
          ok: true,
          path: args.path,
          content
        };
      }

      case "list_dir": {
        const args = listDirSchema.parse(toolCall.arguments);
        const entries = await this.sessionManager.listDirectory(sessionId, args.path);
        return {
          ok: true,
          path: args.path,
          entries
        };
      }

      case "run_command": {
        const args = runCommandSchema.parse(toolCall.arguments);
        const result = await this.sessionManager.runCommand(sessionId, args.command);
        return {
          ok: result.exitCode === 0,
          command: args.command,
          exitCode: result.exitCode,
          output: truncate(result.output, 12_000)
        };
      }

      default: {
        const exhaustiveCheck: never = toolCall.name;
        throw new Error(`Unknown tool: ${exhaustiveCheck}`);
      }
    }
  }
}

function truncate(input: string, maxLength: number): string {
  if (input.length <= maxLength) {
    return input;
  }

  return `${input.slice(0, maxLength)}\n...truncated...`;
}
