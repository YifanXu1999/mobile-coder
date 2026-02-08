import { randomUUID } from "node:crypto";
import type { AgentMessage, AgentProvider, AgentProviderInput, AgentProviderOutput, ToolCall } from "../types.js";

interface OpenAiProviderOptions {
  apiKey: string;
  model: string;
}

interface OpenAiToolCall {
  id: string;
  function: {
    name: string;
    arguments: string;
  };
}

interface OpenAiChoice {
  message: {
    content: string | null;
    tool_calls?: OpenAiToolCall[];
  };
}

interface OpenAiResponse {
  choices: OpenAiChoice[];
}

export class OpenAiProvider implements AgentProvider {
  readonly providerName = "openai";

  constructor(private readonly options: OpenAiProviderOptions) {}

  async complete(input: AgentProviderInput): Promise<AgentProviderOutput> {
    if (!this.options.apiKey) {
      throw new Error("OPENAI_API_KEY is required when AGENT_PROVIDER=openai");
    }

    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.options.apiKey}`
      },
      body: JSON.stringify({
        model: this.options.model,
        messages: input.messages.map((message) => this.toOpenAiMessage(message)),
        tools: input.tools.map((tool) => ({
          type: "function",
          function: {
            name: tool.name,
            description: tool.description,
            parameters: tool.inputSchema
          }
        })),
        tool_choice: "auto"
      })
    });

    if (!response.ok) {
      const body = await response.text();
      throw new Error(`OpenAI request failed (${response.status}): ${body}`);
    }

    const data = (await response.json()) as OpenAiResponse;
    const firstChoice = data.choices[0];

    if (!firstChoice) {
      return {};
    }

    const toolCalls = (firstChoice.message.tool_calls ?? []).map<ToolCall>((call) => ({
      id: call.id || randomUUID(),
      name: call.function.name as ToolCall["name"],
      arguments: safeJsonParse(call.function.arguments)
    }));

    return {
      text: firstChoice.message.content ?? undefined,
      toolCalls: toolCalls.length > 0 ? toolCalls : undefined
    };
  }

  private toOpenAiMessage(message: AgentMessage): Record<string, unknown> {
    if (message.role === "tool") {
      return {
        role: "tool",
        content: message.content,
        tool_call_id: message.toolCallId
      };
    }

    if (message.role === "assistant" && message.toolCalls && message.toolCalls.length > 0) {
      return {
        role: "assistant",
        content: message.content || null,
        tool_calls: message.toolCalls.map((toolCall) => ({
          id: toolCall.id,
          type: "function",
          function: {
            name: toolCall.name,
            arguments: JSON.stringify(toolCall.arguments)
          }
        }))
      };
    }

    return {
      role: message.role,
      content: message.content
    };
  }
}

function safeJsonParse(raw: string): Record<string, unknown> {
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return {};
  }
}
