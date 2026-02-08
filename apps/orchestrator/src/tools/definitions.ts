export type AgentToolName = "write_file" | "read_file" | "list_dir" | "run_command";

export interface AgentToolDefinition {
  name: AgentToolName;
  description: string;
  inputSchema: Record<string, unknown>;
}

export const TOOL_DEFINITIONS: AgentToolDefinition[] = [
  {
    name: "write_file",
    description: "Create or overwrite a file in the workspace",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Path relative to workspace root" },
        content: { type: "string", description: "UTF-8 file content" }
      },
      required: ["path", "content"],
      additionalProperties: false
    }
  },
  {
    name: "read_file",
    description: "Read a UTF-8 file from workspace",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Path relative to workspace root" }
      },
      required: ["path"],
      additionalProperties: false
    }
  },
  {
    name: "list_dir",
    description: "List entries in a directory",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Directory path relative to workspace root", default: "." }
      },
      required: ["path"],
      additionalProperties: false
    }
  },
  {
    name: "run_command",
    description: "Run a shell command inside the sandboxed container",
    inputSchema: {
      type: "object",
      properties: {
        command: { type: "string", description: "Bash command to execute" }
      },
      required: ["command"],
      additionalProperties: false
    }
  }
];
