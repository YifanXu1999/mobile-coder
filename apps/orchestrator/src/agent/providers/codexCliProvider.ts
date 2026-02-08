import type { AgentProvider, AgentProviderInput, AgentProviderOutput } from "../types.js";

export class CodexCliProvider implements AgentProvider {
  readonly providerName = "codex_cli";

  async complete(_input: AgentProviderInput): Promise<AgentProviderOutput> {
    throw new Error("codex_cli provider does not use runAgentLoop");
  }
}
