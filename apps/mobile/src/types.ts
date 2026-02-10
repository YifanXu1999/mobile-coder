export type SideKey = "chat" | "files" | "preview";

export type ConnectionState = "disconnected" | "connecting" | "connected";

export type FileTreeNode = {
  name: string;
  path: string;
  kind: "file" | "directory";
  children?: FileTreeNode[];
};

export type TreeRow = FileTreeNode & { depth: number };

export type ChatMessage = {
  role: "user" | "assistant" | "system";
  text: string;
};

export type AssistantBlockKind =
  | "status"
  | "section"
  | "paragraph"
  | "list"
  | "details"
  | "code"
  | "diff"
  | "error";

export type AssistantDetailPair = {
  key: string;
  value: string;
};

export type AssistantBlock = {
  kind: AssistantBlockKind;
  text: string;
  title?: string;
  items?: string[];
  pairs?: AssistantDetailPair[];
  ordered?: boolean;
  meta?: string;
};
