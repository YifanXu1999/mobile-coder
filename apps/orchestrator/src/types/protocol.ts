export const SOCKET_EVENTS = {
  SESSION_STATUS: "session:status",
  FILE_TREE: "fs:tree",
  FILE_CHANGED: "fs:changed",
  FILE_CONTENT: "fs:file",
  TERMINAL_DATA: "terminal:data",
  TERMINAL_EXIT: "terminal:exit",
  AGENT_MESSAGE: "agent:message",
  AGENT_DONE: "agent:done",
  AGENT_TOOL: "agent:tool",
  PREVIEW_URL: "preview:url",
  ERROR: "error"
} as const;

export type SocketEventName = (typeof SOCKET_EVENTS)[keyof typeof SOCKET_EVENTS];

export type SessionStatus = "starting" | "ready" | "stopped" | "error";

export interface FileTreeNode {
  name: string;
  path: string;
  kind: "file" | "directory";
  children?: FileTreeNode[];
}
