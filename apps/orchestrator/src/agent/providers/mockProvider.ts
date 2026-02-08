import { randomUUID } from "node:crypto";
import type { AgentProvider, AgentProviderInput, AgentProviderOutput } from "../types.js";

export class MockProvider implements AgentProvider {
  readonly providerName = "mock";

  async complete(input: AgentProviderInput): Promise<AgentProviderOutput> {
    const lastUserMessage = [...input.messages].reverse().find((message) => message.role === "user")?.content ?? "";
    const normalized = lastUserMessage.toLowerCase();

    if (normalized.includes("html") && normalized.includes("red button")) {
      return {
        toolCalls: [
          {
            id: randomUUID(),
            name: "write_file",
            arguments: {
              path: "index.html",
              content: `<!doctype html>
<html>
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Thin IDE Demo</title>
  </head>
  <body>
    <button style="background:red;color:white;padding:12px 18px;border:none;border-radius:8px;">Click me</button>
  </body>
</html>
`
            }
          }
        ]
      };
    }

    if (normalized.includes("list") && normalized.includes("file")) {
      return {
        toolCalls: [
          {
            id: randomUUID(),
            name: "list_dir",
            arguments: {
              path: "."
            }
          }
        ]
      };
    }

    if (normalized.startsWith("run ")) {
      return {
        toolCalls: [
          {
            id: randomUUID(),
            name: "run_command",
            arguments: {
              command: lastUserMessage.slice(4)
            }
          }
        ]
      };
    }

    return {
      text: "Mock provider is active. I can call tools, but for richer generation switch to AGENT_PROVIDER=openai with a key."
    };
  }
}
