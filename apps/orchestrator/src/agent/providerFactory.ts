import { appConfig } from "../config.js";
import type { AgentProvider } from "./types.js";
import { CodexCliProvider } from "./providers/codexCliProvider.js";
import { MockProvider } from "./providers/mockProvider.js";
import { OpenAiProvider } from "./providers/openAiProvider.js";

export function createAgentProvider(): AgentProvider {
  if (appConfig.agentProvider === "openai") {
    return new OpenAiProvider({
      apiKey: appConfig.openAiApiKey ?? "",
      model: appConfig.openAiModel
    });
  }

  if (appConfig.agentProvider === "codex_cli") {
    return new CodexCliProvider();
  }

  return new MockProvider();
}
