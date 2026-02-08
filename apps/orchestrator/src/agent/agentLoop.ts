import type { AgentProvider, AgentMessage } from "./types.js";
import { TOOL_DEFINITIONS } from "../tools/definitions.js";
import type { ToolExecutor } from "../tools/toolExecutor.js";

export interface AgentLoopOptions {
  sessionId: string;
  userMessage: string;
  provider: AgentProvider;
  toolExecutor: ToolExecutor;
  maxSteps: number;
  onAgentMessage: (content: string) => void;
  onAgentTool: (payload: Record<string, unknown>) => void;
}

const SYSTEM_PROMPT = [
  "You are a coding agent operating inside a sandboxed workspace.",
  "Use tools to inspect files, write files, and run commands.",
  "Keep edits minimal and explain results clearly.",
  "Never reference files outside workspace root.",
  "After tool usage, provide a concise summary of what changed."
].join(" ");

export async function runAgentLoop(options: AgentLoopOptions): Promise<void> {
  const messages: AgentMessage[] = [
    {
      role: "system",
      content: SYSTEM_PROMPT
    },
    {
      role: "user",
      content: options.userMessage
    }
  ];

  for (let step = 0; step < options.maxSteps; step += 1) {
    const modelOutput = await options.provider.complete({
      messages,
      tools: TOOL_DEFINITIONS
    });

    if (modelOutput.toolCalls && modelOutput.toolCalls.length > 0) {
      messages.push({
        role: "assistant",
        content: modelOutput.text ?? "",
        toolCalls: modelOutput.toolCalls
      });

      if (modelOutput.text) {
        options.onAgentMessage(modelOutput.text);
      }

      for (const toolCall of modelOutput.toolCalls) {
        options.onAgentTool({
          phase: "request",
          toolCall
        });

        const result = await options.toolExecutor.execute(options.sessionId, toolCall);

        options.onAgentTool({
          phase: "result",
          toolCall,
          result
        });

        messages.push({
          role: "tool",
          toolCallId: toolCall.id,
          name: toolCall.name,
          content: JSON.stringify(result)
        });
      }

      continue;
    }

    if (modelOutput.text) {
      messages.push({
        role: "assistant",
        content: modelOutput.text
      });
      options.onAgentMessage(modelOutput.text);
      return;
    }

    options.onAgentMessage("Agent completed without additional output.");
    return;
  }

  options.onAgentMessage(`Agent stopped after reaching max steps (${options.maxSteps}).`);
}
