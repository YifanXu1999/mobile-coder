import type { AgentToolDefinition, AgentToolName } from "../tools/definitions.js";

export type AgentRole = "system" | "user" | "assistant" | "tool";

export interface ToolCall {
  id: string;
  name: AgentToolName;
  arguments: Record<string, unknown>;
}

export interface AgentMessage {
  role: AgentRole;
  content: string;
  toolCallId?: string;
  name?: AgentToolName;
  toolCalls?: ToolCall[];
}

export interface AgentProviderInput {
  messages: AgentMessage[];
  tools: AgentToolDefinition[];
}

export interface AgentProviderOutput {
  text?: string;
  toolCalls?: ToolCall[];
}

export interface AgentProvider {
  readonly providerName: string;
  complete(input: AgentProviderInput): Promise<AgentProviderOutput>;
}
