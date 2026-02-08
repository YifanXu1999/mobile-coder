import { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View
} from "react-native";
import SyntaxHighlighter from "react-native-syntax-highlighter";
import { io, type Socket } from "socket.io-client";
import { WebView } from "react-native-webview";

type TabKey = "chat" | "files" | "logs" | "preview";

type FileTreeNode = {
  name: string;
  path: string;
  kind: "file" | "directory";
  children?: FileTreeNode[];
};

type ChatMessage = {
  role: "user" | "assistant" | "system";
  text: string;
};

const ORCHESTRATOR_URL = process.env.EXPO_PUBLIC_ORCHESTRATOR_URL ?? "http://localhost:8787";

export default function App() {
  const [tab, setTab] = useState<TabKey>("chat");
  const [sessionId, setSessionId] = useState<string>("");
  const [tree, setTree] = useState<FileTreeNode | null>(null);
  const [selectedPath, setSelectedPath] = useState<string>("");
  const [fileContent, setFileContent] = useState<string>("");
  const [commandText, setCommandText] = useState<string>("");
  const [agentMessages, setAgentMessages] = useState<string[]>([]);
  const [logs, setLogs] = useState<string[]>([]);
  const [previewUrl, setPreviewUrl] = useState<string>("");
  const [busy, setBusy] = useState<boolean>(false);
  const [orchestratorUrl, setOrchestratorUrl] = useState<string>(ORCHESTRATOR_URL);
  const [providerName, setProviderName] = useState<string>("");
  const [connectionState, setConnectionState] = useState<"disconnected" | "connecting" | "connected">(
    "disconnected"
  );
  const [localRepoPath, setLocalRepoPath] = useState<string>("");
  const [sending, setSending] = useState<boolean>(false);

  const socketRef = useRef<Socket | null>(null);
  const chatScrollRef = useRef<ScrollView | null>(null);
  const logsStoreRef = useRef<string[]>([]);
  const pendingAgentMessagesRef = useRef<string[]>([]);
  const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tabRef = useRef<TabKey>("chat");

  useEffect(() => {
    tabRef.current = tab;
    if (tab === "logs") {
      setLogs(logsStoreRef.current);
    }
  }, [tab]);

  function flushRealtimeBuffers() {
    flushTimerRef.current = null;
    const agentBatch = pendingAgentMessagesRef.current.splice(0, pendingAgentMessagesRef.current.length);

    if (tabRef.current === "logs") {
      setLogs(logsStoreRef.current);
    }

    if (agentBatch.length > 0) {
      setAgentMessages((prev) => appendAgentMessagesWithMerge(prev, agentBatch, 200));
    }
  }

  function scheduleRealtimeFlush() {
    if (flushTimerRef.current) {
      return;
    }

    flushTimerRef.current = setTimeout(() => {
      flushRealtimeBuffers();
    }, 80);
  }

  function enqueueLogChunk(chunk: string) {
    logsStoreRef.current = appendWithCap(logsStoreRef.current, chunk, 500);
    if (tabRef.current === "logs") {
      scheduleRealtimeFlush();
    }
  }

  function enqueueAgentMessage(content: string) {
    pendingAgentMessagesRef.current.push(content);
    scheduleRealtimeFlush();
  }

  useEffect(() => {
    return () => {
      if (flushTimerRef.current) {
        clearTimeout(flushTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!sessionId) {
      return;
    }

    const socket = io(orchestratorUrl, {
      transports: ["websocket"],
      query: { sessionId }
    });

    socket.on("terminal:data", (payload: { chunk: string }) => {
      enqueueLogChunk(payload.chunk);
    });

    socket.on("agent:message", (payload: { content: string }) => {
      enqueueAgentMessage(payload.content);
    });

    socket.on("fs:tree", (payload: { tree: FileTreeNode }) => {
      setTree(payload.tree);
    });

    socket.on("preview:url", (payload: { url: string }) => {
      setPreviewUrl(payload.url);
      setTab("preview");
    });

    socket.on("error", (payload: { message: string }) => {
      enqueueAgentMessage(`Error: ${payload.message}`);
    });

    socketRef.current = socket;

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [orchestratorUrl, sessionId]);

  const flattenedTree = useMemo(() => {
    if (!tree) {
      return [];
    }

    return flattenTree(tree);
  }, [tree]);

  const chatMessages = useMemo<ChatMessage[]>(() => {
    return agentMessages.map((line) => {
      if (line.startsWith("You: ")) {
        return { role: "user", text: line.replace(/^You:\s*/, "") };
      }
      if (line.startsWith("Error: ")) {
        return { role: "system", text: line };
      }
      return { role: "assistant", text: line };
    });
  }, [agentMessages]);

  function addSystemMessage(text: string) {
    enqueueAgentMessage(`Error: ${text}`);
  }

  async function connectToCodex() {
    setConnectionState("connecting");
    try {
      const response = await fetch(`${orchestratorUrl}/health`);
      if (!response.ok) {
        throw new Error(`Health check failed with status ${response.status}`);
      }

      const data = (await response.json()) as { ok: boolean; provider: string };
      if (!data.ok) {
        throw new Error("Health endpoint returned not-ok");
      }

      setProviderName(data.provider);
      setConnectionState("connected");
    } catch (error) {
      setConnectionState("disconnected");
      const message = error instanceof Error ? error.message : "Failed to connect";
      addSystemMessage(`Cannot connect to Codex at ${orchestratorUrl}. ${message}`);
    }
  }

  async function createSession() {
    setBusy(true);
    try {
      if (connectionState !== "connected") {
        await connectToCodex();
      }

      const sessionBody = localRepoPath.trim()
        ? { mode: "local" as const, localWorkspacePath: localRepoPath.trim() }
        : {};

      const response = await fetch(`${orchestratorUrl}/api/sessions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify(sessionBody)
      });
      if (!response.ok) {
        throw new Error(`Create session failed with status ${response.status}`);
      }
      const data = (await response.json()) as { sessionId: string };
      setSessionId(data.sessionId);

      logsStoreRef.current = [];
      pendingAgentMessagesRef.current = [];
      if (flushTimerRef.current) {
        clearTimeout(flushTimerRef.current);
        flushTimerRef.current = null;
      }

      setAgentMessages([]);
      setLogs([]);
      await refreshTree(data.sessionId);
      setTab("chat");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Session creation failed";
      addSystemMessage(message);
    } finally {
      setBusy(false);
    }
  }

  async function refreshTree(activeSessionId?: string) {
    const sid = activeSessionId ?? sessionId;
    if (!sid) {
      return;
    }

    const response = await fetch(`${orchestratorUrl}/api/sessions/${sid}/tree?path=.`);
    const data = (await response.json()) as FileTreeNode;
    setTree(data);
  }

  async function openFile(path: string) {
    if (!sessionId) {
      return;
    }

    const response = await fetch(
      `${orchestratorUrl}/api/sessions/${sessionId}/file?path=${encodeURIComponent(path)}`
    );
    const data = (await response.json()) as { content: string };
    setSelectedPath(path);
    setFileContent(data.content);
  }

  async function sendAgentCommand() {
    if (sending) {
      return;
    }

    if (!commandText.trim() || !sessionId) {
      if (!sessionId) {
        addSystemMessage("Create a session first, then send a build command.");
      }
      return;
    }

    const message = commandText.trim();
    setCommandText("");
    Keyboard.dismiss();

    setAgentMessages((prev) => appendWithCap(prev, `You: ${message}`, 200));

    try {
      setSending(true);
      const response = await fetch(`${orchestratorUrl}/api/sessions/${sessionId}/command`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ message })
      });

      if (!response.ok) {
        throw new Error(`Send command failed with status ${response.status}`);
      }
    } catch (error) {
      const failMessage = error instanceof Error ? error.message : "Unknown command failure";
      addSystemMessage(failMessage);
    } finally {
      setSending(false);
    }
  }

  async function startPreview() {
    if (!sessionId) {
      return;
    }

    const response = await fetch(`${orchestratorUrl}/api/sessions/${sessionId}/preview`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        command: "npm run dev -- --host 0.0.0.0 --port 3000",
        port: 3000
      })
    });

    const data = (await response.json()) as { url: string };
    setPreviewUrl(data.url);
    setTab("preview");
  }

  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.topBar}>
        <Text style={styles.title}>Thin IDE</Text>
        <Text style={styles.subtitle}>{sessionId ? `Session ${sessionId.slice(0, 8)}` : "No session"}</Text>
        <TextInput
          style={styles.serverInput}
          value={orchestratorUrl}
          onChangeText={setOrchestratorUrl}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="Codex server URL, e.g. http://192.168.1.25:8787"
          placeholderTextColor="#8d98aa"
        />
        <TextInput
          style={styles.serverInput}
          value={localRepoPath}
          onChangeText={setLocalRepoPath}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="Local repo path on Mac, e.g. /Users/name/project (optional)"
          placeholderTextColor="#8d98aa"
        />
        <View style={styles.topActions}>
          <Pressable style={styles.ghostButton} onPress={connectToCodex} disabled={connectionState === "connecting"}>
            <Text style={styles.ghostButtonText}>
              {connectionState === "connecting" ? "Connecting..." : "Connect Codex"}
            </Text>
          </Pressable>
          <Pressable style={styles.primaryButton} onPress={createSession} disabled={busy}>
            {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryButtonText}>New Session</Text>}
          </Pressable>
        </View>
        <Text style={styles.connectionMeta}>
          {connectionState === "connected"
            ? `Connected (${providerName || "unknown provider"})`
            : "Disconnected"}
        </Text>
      </View>

      <View style={styles.tabRow}>
        {(["chat", "files", "logs", "preview"] as TabKey[]).map((tabKey) => (
          <Pressable
            key={tabKey}
            style={[styles.tabButton, tabKey === tab && styles.tabButtonActive]}
            onPress={() => setTab(tabKey)}
          >
            <Text style={[styles.tabText, tabKey === tab && styles.tabTextActive]}>{tabKey.toUpperCase()}</Text>
          </Pressable>
        ))}
      </View>

      {tab === "chat" ? (
        <KeyboardAvoidingView
          style={[styles.panel, styles.chatPanel]}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          keyboardVerticalOffset={Platform.OS === "ios" ? 16 : 0}
        >
          <View style={styles.chatHeader}>
            <Text style={styles.chatHeaderTitle}>Chat</Text>
            <View style={styles.chatChips}>
              <View style={[styles.chatChip, connectionState === "connected" ? styles.chatChipOnline : styles.chatChipOffline]}>
                <Text style={styles.chatChipText}>{connectionState === "connected" ? "Codex Online" : "Codex Offline"}</Text>
              </View>
              <View style={styles.chatChip}>
                <Text style={styles.chatChipText}>{chatMessages.length} msgs</Text>
              </View>
            </View>
          </View>

          <ScrollView
            ref={chatScrollRef}
            style={styles.chatScroll}
            contentContainerStyle={styles.chatContent}
            keyboardShouldPersistTaps="handled"
            onContentSizeChange={() => chatScrollRef.current?.scrollToEnd({ animated: true })}
          >
            {chatMessages.length === 0 ? (
              <View style={styles.emptyChatCard}>
                <Text style={styles.emptyChatTitle}>Start a conversation</Text>
                <Text style={styles.emptyChatBody}>
                  Create a session, then describe what to build. You can ask for UI, code changes, or bug fixes.
                </Text>
              </View>
            ) : null}

            {chatMessages.map((message, idx) => (
              <View
                key={`${idx}-${message.text.slice(0, 24)}`}
                style={[
                  styles.chatBubbleWrap,
                  message.role === "user" ? styles.chatBubbleWrapUser : styles.chatBubbleWrapAssistant
                ]}
              >
                <View
                  style={[
                    styles.chatBubble,
                    message.role === "user" && styles.chatBubbleUser,
                    message.role === "assistant" && styles.chatBubbleAssistant,
                    message.role === "system" && styles.chatBubbleSystem
                  ]}
                >
                  <Text
                    style={[
                      styles.chatBubbleText,
                      message.role === "user" && styles.chatBubbleTextUser,
                      message.role === "system" && styles.chatBubbleTextSystem
                    ]}
                  >
                    {message.text}
                  </Text>
                </View>
              </View>
            ))}
          </ScrollView>

          <View style={styles.chatComposerWrap}>
            <View style={styles.chatComposer}>
              <TextInput
                style={styles.chatInput}
                value={commandText}
                onChangeText={setCommandText}
                placeholder="Message Thin IDE..."
                placeholderTextColor="#8f97aa"
                editable={Boolean(sessionId)}
                multiline
                returnKeyType="send"
                onSubmitEditing={() => {
                  void sendAgentCommand();
                }}
              />
              <Pressable
                style={[styles.chatSendButton, sending && styles.chatSendButtonDisabled]}
                onPress={() => {
                  void sendAgentCommand();
                }}
                hitSlop={8}
                disabled={sending}
              >
                <Text style={styles.chatSendButtonText}>{sending ? "Sending..." : "Send"}</Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      ) : null}

      {tab === "files" ? (
        <View style={styles.panel}>
          <View style={styles.fileToolbar}>
            <Pressable style={styles.secondaryButton} onPress={() => refreshTree()}>
              <Text style={styles.secondaryButtonText}>Refresh Tree</Text>
            </Pressable>
          </View>

          <ScrollView style={styles.treeScroll}>
            {flattenedTree.map((node) => (
              <Pressable
                key={node.path}
                style={styles.treeRow}
                onPress={() => {
                  if (node.kind === "file") {
                    void openFile(node.path);
                  }
                }}
              >
                <Text style={styles.treeText}>{`${"  ".repeat(node.depth)}${node.kind === "directory" ? "[DIR]" : "[FILE]"} ${node.path}`}</Text>
              </Pressable>
            ))}
          </ScrollView>

          <Text style={styles.fileName}>{selectedPath || "Select a file"}</Text>
          <ScrollView style={styles.fileContent}>
            <SyntaxHighlighter
              language={detectLanguage(selectedPath)}
              highlighter="hljs"
              customStyle={styles.codeBlock}
            >
              {fileContent || "// file content appears here"}
            </SyntaxHighlighter>
          </ScrollView>
        </View>
      ) : null}

      {tab === "logs" ? (
        <View style={styles.panel}>
          <ScrollView style={styles.logsPanel} contentContainerStyle={styles.logsContent}>
            {logs.map((line, idx) => (
              <Text key={`${idx}-${line.slice(0, 10)}`} style={styles.logLine}>
                {line}
              </Text>
            ))}
          </ScrollView>
        </View>
      ) : null}

      {tab === "preview" ? (
        <View style={styles.panel}>
          <View style={styles.fileToolbar}>
            <Pressable style={styles.secondaryButton} onPress={startPreview}>
              <Text style={styles.secondaryButtonText}>Start Preview</Text>
            </Pressable>
          </View>
          {previewUrl ? (
            <WebView source={{ uri: previewUrl }} style={styles.preview} />
          ) : (
            <View style={styles.emptyPreview}>
              <Text style={styles.subtitle}>Preview URL will appear here after startup.</Text>
            </View>
          )}
        </View>
      ) : null}
    </SafeAreaView>
  );
}

function appendWithCap(items: string[], value: string, cap: number): string[] {
  const next = [...items, value];
  return next.slice(Math.max(0, next.length - cap));
}

function appendManyWithCap(items: string[], values: string[], cap: number): string[] {
  const next = [...items, ...values];
  return next.slice(Math.max(0, next.length - cap));
}

function appendAgentMessagesWithMerge(items: string[], values: string[], cap: number): string[] {
  const next = [...items];

  for (const value of values) {
    if (!value) {
      continue;
    }

    const isSpecial = value.startsWith("You: ") || value.startsWith("Error: ");
    const last = next[next.length - 1];
    const canMergeIntoLast =
      !isSpecial && Boolean(last) && !last.startsWith("You: ") && !last.startsWith("Error: ");

    if (canMergeIntoLast) {
      next[next.length - 1] = `${last}\n${value}`.slice(-24_000);
      continue;
    }

    next.push(value.slice(0, 24_000));
  }

  return next.slice(Math.max(0, next.length - cap));
}

function flattenTree(tree: FileTreeNode): Array<FileTreeNode & { depth: number }> {
  const result: Array<FileTreeNode & { depth: number }> = [];

  function visit(node: FileTreeNode, depth: number) {
    result.push({ ...node, depth });

    if (node.children) {
      node.children.forEach((child) => visit(child, depth + 1));
    }
  }

  visit(tree, 0);
  return result;
}

function detectLanguage(path: string): string {
  if (path.endsWith(".tsx") || path.endsWith(".ts")) {
    return "typescript";
  }
  if (path.endsWith(".js") || path.endsWith(".jsx")) {
    return "javascript";
  }
  if (path.endsWith(".py")) {
    return "python";
  }
  if (path.endsWith(".json")) {
    return "json";
  }
  if (path.endsWith(".html")) {
    return "html";
  }

  return "plaintext";
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "#ecf2fa"
  },
  topBar: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderColor: "#e2e8f0"
  },
  title: {
    fontSize: 24,
    fontWeight: "700",
    color: "#0f172a"
  },
  subtitle: {
    marginTop: 4,
    color: "#475569"
  },
  serverInput: {
    marginTop: 10,
    borderWidth: 1,
    borderColor: "#cfd8e6",
    borderRadius: 12,
    backgroundColor: "#ffffff",
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: "#1b2943",
    fontSize: 14
  },
  topActions: {
    marginTop: 8,
    flexDirection: "row",
    gap: 8
  },
  ghostButton: {
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#97a6be",
    backgroundColor: "#f8fbff",
    paddingHorizontal: 12,
    justifyContent: "center"
  },
  ghostButtonText: {
    color: "#243757",
    fontWeight: "600"
  },
  primaryButton: {
    alignSelf: "flex-start",
    backgroundColor: "#0f172a",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8
  },
  primaryButtonText: {
    color: "#fff",
    fontWeight: "600"
  },
  connectionMeta: {
    marginTop: 6,
    color: "#586a86",
    fontSize: 12
  },
  tabRow: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderColor: "#e2e8f0"
  },
  tabButton: {
    flex: 1,
    paddingVertical: 10,
    alignItems: "center"
  },
  tabButtonActive: {
    backgroundColor: "#e2e8f0"
  },
  tabText: {
    color: "#64748b",
    fontWeight: "600",
    fontSize: 12
  },
  tabTextActive: {
    color: "#0f172a"
  },
  panel: {
    flex: 1,
    padding: 12
  },
  chatPanel: {
    paddingTop: 6
  },
  chatHeader: {
    paddingHorizontal: 4,
    marginBottom: 10
  },
  chatHeaderTitle: {
    fontSize: 34,
    fontWeight: "700",
    color: "#1f2a44",
    letterSpacing: -0.7
  },
  chatChips: {
    marginTop: 8,
    flexDirection: "row",
    gap: 8
  },
  chatChip: {
    borderRadius: 999,
    backgroundColor: "#d8e3f4",
    paddingHorizontal: 10,
    paddingVertical: 5
  },
  chatChipOnline: {
    backgroundColor: "#d7f6e1"
  },
  chatChipOffline: {
    backgroundColor: "#fbe2e7"
  },
  chatChipText: {
    color: "#324153",
    fontSize: 12,
    fontWeight: "600"
  },
  chatScroll: {
    flex: 1,
    borderRadius: 22,
    backgroundColor: "#f8fbff",
    borderWidth: 1,
    borderColor: "#d6e3f3"
  },
  chatContent: {
    padding: 14,
    paddingBottom: 24,
    gap: 10
  },
  emptyChatCard: {
    borderRadius: 16,
    backgroundColor: "#e9f0fb",
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: "#d4e2f4"
  },
  emptyChatTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: "#23314d"
  },
  emptyChatBody: {
    marginTop: 4,
    fontSize: 13,
    lineHeight: 18,
    color: "#4f607d"
  },
  chatBubbleWrap: {
    width: "100%"
  },
  chatBubbleWrapUser: {
    alignItems: "flex-end"
  },
  chatBubbleWrapAssistant: {
    alignItems: "flex-start"
  },
  chatBubble: {
    borderRadius: 20,
    maxWidth: "84%",
    paddingHorizontal: 14,
    paddingVertical: 10
  },
  chatBubbleUser: {
    backgroundColor: "#1d2b45",
    borderBottomRightRadius: 8
  },
  chatBubbleAssistant: {
    backgroundColor: "#ffffff",
    borderWidth: 1,
    borderColor: "#d9e3f3",
    borderBottomLeftRadius: 8
  },
  chatBubbleSystem: {
    backgroundColor: "#fff2f4",
    borderWidth: 1,
    borderColor: "#f8d0d6"
  },
  chatBubbleText: {
    color: "#22314f",
    fontSize: 16,
    lineHeight: 22
  },
  chatBubbleTextUser: {
    color: "#f7faff"
  },
  chatBubbleTextSystem: {
    color: "#9b1530"
  },
  chatComposerWrap: {
    marginTop: 10,
    paddingBottom: Platform.OS === "ios" ? 2 : 0
  },
  chatComposer: {
    borderRadius: 22,
    backgroundColor: "#ffffff",
    borderWidth: 1,
    borderColor: "#d6e2f2",
    paddingLeft: 14,
    paddingRight: 10,
    paddingTop: 8,
    paddingBottom: 8,
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8
  },
  chatInput: {
    flex: 1,
    maxHeight: 120,
    minHeight: 24,
    fontSize: 16,
    lineHeight: 21,
    color: "#1f2a44"
  },
  chatSendButton: {
    backgroundColor: "#0f172a",
    borderRadius: 15,
    minHeight: 36,
    minWidth: 92,
    paddingHorizontal: 14,
    alignItems: "center",
    justifyContent: "center"
  },
  chatSendButtonDisabled: {
    opacity: 0.7
  },
  chatSendButtonText: {
    color: "#f8faff",
    fontWeight: "700"
  },
  secondaryButton: {
    backgroundColor: "#1d4ed8",
    borderRadius: 8,
    paddingHorizontal: 12,
    justifyContent: "center"
  },
  secondaryButtonText: {
    color: "#fff",
    fontWeight: "600"
  },
  fileToolbar: {
    flexDirection: "row",
    justifyContent: "flex-start",
    marginBottom: 10
  },
  treeScroll: {
    maxHeight: 220,
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 8,
    backgroundColor: "#fff"
  },
  treeRow: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderColor: "#f1f5f9"
  },
  treeText: {
    color: "#1e293b"
  },
  fileName: {
    marginTop: 10,
    marginBottom: 6,
    color: "#334155",
    fontWeight: "600"
  },
  fileContent: {
    flex: 1,
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 8,
    backgroundColor: "#ffffff"
  },
  codeBlock: {
    padding: 10,
    fontSize: 12,
    lineHeight: 18,
    backgroundColor: "#fff"
  },
  logsPanel: {
    flex: 1,
    borderWidth: 1,
    borderColor: "#0f172a",
    borderRadius: 8,
    backgroundColor: "#000"
  },
  logsContent: {
    padding: 10,
    gap: 3
  },
  logLine: {
    color: "#22c55e",
    fontSize: 12,
    fontFamily: "Courier"
  },
  preview: {
    flex: 1,
    borderRadius: 8,
    overflow: "hidden"
  },
  emptyPreview: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 8,
    backgroundColor: "#fff"
  }
});
