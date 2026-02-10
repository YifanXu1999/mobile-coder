import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Keyboard, Pressable, Text, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { io } from "socket.io-client";
import { ChatPanel } from "./src/components/ChatPanel";
import { FilePreviewPanel } from "./src/components/FilePreviewPanel";
import { PreviewPanel } from "./src/components/PreviewPanel";
import { Sidebar } from "./src/components/Sidebar";
import { DEFAULT_WORKSPACE_PATH, getOrchestratorUrl } from "./src/config";
import { appStyles } from "./src/styles/appStyles";
import type { ConnectionState, FileTreeNode, SideKey } from "./src/types";
import { appendAgentMessagesWithMerge, appendWithCap, toChatMessages } from "./src/utils/chat";
import {
  extractPreviewPortFromCommand,
  normalizePreviewUrl,
  rewriteLoopbackToOrchestratorHost
} from "./src/utils/preview";
import { buildVisibleTreeRows } from "./src/utils/tree";

const PREVIEW_LOAD_TIMEOUT_MS = 10_000;

export default function App() {
  const [activeSide, setActiveSide] = useState<SideKey>("chat");
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);
  const [sessionId, setSessionId] = useState<string>("");
  const [tree, setTree] = useState<FileTreeNode | null>(null);
  const [expandedDirectories, setExpandedDirectories] = useState<Set<string>>(() => new Set(["."]));
  const [selectedPath, setSelectedPath] = useState<string>("");
  const [fileContent, setFileContent] = useState<string>("");
  const [commandText, setCommandText] = useState<string>("");
  const [agentMessages, setAgentMessages] = useState<string[]>([]);
  const [connectionState, setConnectionState] = useState<ConnectionState>("disconnected");
  const [sending, setSending] = useState<boolean>(false);
  const [generating, setGenerating] = useState<boolean>(false);
  const [previewUrl, setPreviewUrl] = useState<string>("");
  const [previewInputUrl, setPreviewInputUrl] = useState<string>("");
  const [previewCommand, setPreviewCommand] = useState<string>("");
  const [previewPort, setPreviewPort] = useState<string>("3000");
  const [previewLoading, setPreviewLoading] = useState<boolean>(false);
  const [previewReloadToken, setPreviewReloadToken] = useState<number>(0);
  const [previewLoadedOnce, setPreviewLoadedOnce] = useState<boolean>(false);
  const [previewLoadingHint, setPreviewLoadingHint] = useState<string>("");
  const [previewError, setPreviewError] = useState<string>("");

  const pendingAgentMessagesRef = useRef<string[]>([]);
  const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previewLoadTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoConnectStartedRef = useRef<boolean>(false);
  const activeSideRef = useRef<SideKey>("chat");

  useEffect(() => {
    activeSideRef.current = activeSide;
    if (activeSide === "chat" && pendingAgentMessagesRef.current.length > 0) {
      scheduleRealtimeFlush();
    }
  }, [activeSide]);

  function flushRealtimeBuffers() {
    flushTimerRef.current = null;

    if (activeSideRef.current !== "chat") {
      return;
    }

    const agentBatch = pendingAgentMessagesRef.current.splice(0, pendingAgentMessagesRef.current.length);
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

  function enqueueAgentMessage(content: string) {
    pendingAgentMessagesRef.current.push(content);
    scheduleRealtimeFlush();
  }

  function resolvePreviewUrl(raw: string): string | null {
    const normalized = normalizePreviewUrl(raw);
    if (!normalized) {
      return null;
    }

    return rewriteLoopbackToOrchestratorHost(normalized, getOrchestratorUrl());
  }

  function clearPreviewLoadTimeout() {
    if (previewLoadTimeoutRef.current) {
      clearTimeout(previewLoadTimeoutRef.current);
      previewLoadTimeoutRef.current = null;
    }
  }

  function startPreviewLoadCycle() {
    clearPreviewLoadTimeout();
    setPreviewLoading(true);
    setPreviewLoadingHint("");
    previewLoadTimeoutRef.current = setTimeout(() => {
      setPreviewLoading(false);
      setPreviewLoadingHint("Preview response delayed; page may still be loading.");
    }, PREVIEW_LOAD_TIMEOUT_MS);
  }

  function stopPreviewLoadCycle() {
    clearPreviewLoadTimeout();
    setPreviewLoading(false);
  }

  useEffect(() => {
    return () => {
      if (flushTimerRef.current) {
        clearTimeout(flushTimerRef.current);
      }
      clearPreviewLoadTimeout();
    };
  }, []);

  useEffect(() => {
    if (!sessionId) {
      return;
    }

    const socket = io(getOrchestratorUrl(), {
      transports: ["websocket"],
      query: { sessionId }
    });

    socket.on("agent:message", (payload: { content: string }) => {
      enqueueAgentMessage(payload.content);
    });

    socket.on("fs:tree", (payload: { tree: FileTreeNode }) => {
      setTree(payload.tree);
    });

    socket.on("error", (payload: { message: string }) => {
      setGenerating(false);
      enqueueAgentMessage(`Error: ${payload.message}`);
    });

    socket.on("agent:done", () => {
      setGenerating(false);
    });

    socket.on("preview:url", (payload: { url?: string }) => {
      if (!payload?.url) {
        return;
      }

      const rewritten = resolvePreviewUrl(payload.url);
      if (!rewritten) {
        const message = `Received invalid preview URL: ${payload.url}`;
        setPreviewError(message);
        enqueueAgentMessage(`Error: ${message}`);
        return;
      }

      let urlChanged = false;
      setPreviewUrl((prev) => {
        urlChanged = prev !== rewritten;
        return rewritten;
      });
      setPreviewInputUrl(rewritten);
      setPreviewError("");
      setPreviewLoadingHint("");
      if (urlChanged) {
        setPreviewLoadedOnce(false);
      }
      setPreviewReloadToken((prev) => prev + 1);
      startPreviewLoadCycle();
      setActiveSide("preview");
    });

    return () => {
      socket.disconnect();
    };
  }, [sessionId]);

  useEffect(() => {
    if (autoConnectStartedRef.current) {
      return;
    }

    autoConnectStartedRef.current = true;
    void createSession();
  }, []);

  const refreshTree = useCallback(
    async (activeSessionId?: string) => {
      const sid = activeSessionId ?? sessionId;
      if (!sid) {
        return;
      }

      const response = await fetch(`${getOrchestratorUrl()}/api/sessions/${sid}/tree?path=.`);
      const data = (await response.json()) as FileTreeNode;
      setTree(data);

      setExpandedDirectories((prev) => {
        const next = new Set(prev);
        next.add(".");
        return next;
      });
    },
    [sessionId]
  );

  useEffect(() => {
    if (!sessionId) {
      return;
    }

    const timer = setInterval(() => {
      void refreshTree(sessionId).catch(() => {
        // Keep polling best-effort for external filesystem changes.
      });
    }, 4000);

    return () => {
      clearInterval(timer);
    };
  }, [sessionId, refreshTree]);

  const visibleTreeRows = useMemo(
    () => buildVisibleTreeRows(tree, expandedDirectories),
    [tree, expandedDirectories]
  );

  const chatMessages = useMemo(() => toChatMessages(agentMessages), [agentMessages]);

  function addSystemMessage(text: string) {
    enqueueAgentMessage(`Error: ${text}`);
  }

  async function readResponseError(response: Response): Promise<string | null> {
    const contentType = response.headers.get("content-type") ?? "";
    try {
      if (contentType.includes("application/json")) {
        const payload = (await response.json()) as { error?: string; message?: string };
        return payload.error ?? payload.message ?? null;
      }
      const text = (await response.text()).trim();
      return text || null;
    } catch {
      return null;
    }
  }

  function toggleDirectory(path: string) {
    if (path === ".") {
      return;
    }

    setExpandedDirectories((prev) => {
      const next = new Set(prev);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
      }
      return next;
    });
  }

  async function connectToCodex(): Promise<boolean> {
    setConnectionState("connecting");

    try {
      const response = await fetch(`${getOrchestratorUrl()}/health`);
      if (!response.ok) {
        throw new Error(`Health check failed with status ${response.status}`);
      }

      const data = (await response.json()) as { ok: boolean };
      if (!data.ok) {
        throw new Error("Health endpoint returned not-ok");
      }

      setConnectionState("connected");
      return true;
    } catch (error) {
      setConnectionState("disconnected");
      const message = error instanceof Error ? error.message : "Failed to connect";
      addSystemMessage(`Cannot connect to Codex at ${getOrchestratorUrl()}. ${message}`);
      return false;
    }
  }

  async function createSession() {
    try {
      const isConnected = await connectToCodex();
      if (!isConnected) {
        return;
      }

      const response = await fetch(`${getOrchestratorUrl()}/api/sessions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ mode: "local", localWorkspacePath: DEFAULT_WORKSPACE_PATH })
      });

      if (!response.ok) {
        throw new Error(`Create session failed with status ${response.status}`);
      }

      const data = (await response.json()) as { sessionId: string };
      setSessionId(data.sessionId);

      pendingAgentMessagesRef.current = [];
      if (flushTimerRef.current) {
        clearTimeout(flushTimerRef.current);
        flushTimerRef.current = null;
      }

      setAgentMessages([]);
      setGenerating(false);
      setPreviewUrl("");
      setPreviewInputUrl("");
      setPreviewCommand("");
      setPreviewPort("3000");
      setPreviewError("");
      setPreviewReloadToken(0);
      setPreviewLoadedOnce(false);
      setPreviewLoadingHint("");
      setPreviewLoading(false);
      clearPreviewLoadTimeout();
      await refreshTree(data.sessionId);
      setActiveSide("chat");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Session creation failed";
      addSystemMessage(message);
    }
  }

  async function openFile(path: string) {
    if (!sessionId) {
      return;
    }

    const response = await fetch(
      `${getOrchestratorUrl()}/api/sessions/${sessionId}/file?path=${encodeURIComponent(path)}`
    );
    const data = (await response.json()) as { content: string };

    setSelectedPath(path);
    setFileContent(data.content);
    setActiveSide("files");
    setSidebarCollapsed(false);
  }

  async function sendAgentCommand() {
    if (sending || generating) {
      return;
    }

    if (!commandText.trim() || !sessionId) {
      if (!sessionId) {
        addSystemMessage("Session is still connecting. Try again in a moment.");
      }
      return;
    }

    const message = commandText.trim();
    setCommandText("");
    Keyboard.dismiss();
    setAgentMessages((prev) => appendWithCap(prev, `You: ${message}`, 200));

    try {
      setSending(true);
      const response = await fetch(`${getOrchestratorUrl()}/api/sessions/${sessionId}/command`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ message })
      });

      if (!response.ok) {
        throw new Error(`Send command failed with status ${response.status}`);
      }

      setGenerating(true);
    } catch (error) {
      const failMessage = error instanceof Error ? error.message : "Unknown command failure";
      setGenerating(false);
      addSystemMessage(failMessage);
    } finally {
      setSending(false);
    }
  }

  async function startManagedPreview(command: string, port: number, fallbackUrl?: string): Promise<boolean> {
    if (!sessionId) {
      const message = "Session is still connecting. Start preview after session is ready.";
      setPreviewError(message);
      addSystemMessage(message);
      return false;
    }

    setPreviewError("");
    setPreviewLoadingHint("");
    startPreviewLoadCycle();
    let keepLoadingForWebView = false;
    const normalizedCommand = normalizeManagedPreviewCommand(command, port);

    try {
      const response = await fetch(`${getOrchestratorUrl()}/api/sessions/${sessionId}/preview`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ command: normalizedCommand, port })
      });

      if (!response.ok) {
        const details = await readResponseError(response);
        const suffix = details ? `: ${details}` : "";
        throw new Error(`Start preview failed with status ${response.status}${suffix}`);
      }

      const data = (await response.json()) as { url: string };
      const rewritten = resolvePreviewUrl(data.url);
      if (!rewritten) {
        throw new Error(`Invalid preview URL returned: ${data.url}`);
      }
      const finalPreviewUrl = mergePreviewUrlWithPreferredTarget(rewritten, fallbackUrl);
      const urlChanged = finalPreviewUrl !== previewUrl;

      setPreviewUrl(finalPreviewUrl);
      setPreviewInputUrl(finalPreviewUrl);
      setPreviewCommand(normalizedCommand);
      setPreviewPort(String(port));
      setPreviewError("");
      setPreviewLoadingHint("");
      if (urlChanged) {
        setPreviewLoadedOnce(false);
      }
      setPreviewReloadToken((prev) => prev + 1);
      setActiveSide("preview");
      keepLoadingForWebView = true;
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to start preview";
      setPreviewError(message);
      addSystemMessage(`Preview failed. ${message}`);
      if (fallbackUrl) {
        const urlChanged = fallbackUrl !== previewUrl;
        keepLoadingForWebView = true;
        setPreviewUrl(fallbackUrl);
        setPreviewInputUrl(fallbackUrl);
        setPreviewCommand(normalizedCommand);
        setPreviewPort(String(port));
        setPreviewLoadingHint("");
        if (urlChanged) {
          setPreviewLoadedOnce(false);
        }
        setPreviewReloadToken((prev) => prev + 1);
        setActiveSide("preview");
      }
      return false;
    } finally {
      if (!keepLoadingForWebView) {
        stopPreviewLoadCycle();
      }
    }
  }

  async function openManualPreviewUrl() {
    const rewritten = resolvePreviewUrl(previewInputUrl);
    if (!rewritten) {
      setPreviewError("Enter a valid http(s) URL.");
      return false;
    }

    const urlChanged = rewritten !== previewUrl;
    setPreviewUrl(rewritten);
    setPreviewInputUrl(rewritten);
    setPreviewError("");
    setPreviewLoadingHint("");
    if (urlChanged) {
      setPreviewLoadedOnce(false);
    }
    setPreviewReloadToken((prev) => prev + 1);
    startPreviewLoadCycle();
    setActiveSide("preview");
    return true;
  }

  async function runPreview() {
    const command = previewCommand.trim();
    if (!command) {
      await openManualPreviewUrl();
      return;
    }

    const port = Number(previewPort);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      setPreviewError("Port must be a valid integer between 1 and 65535.");
      return;
    }

    await startManagedPreview(command, port);
  }

  function reloadPreview() {
    if (!previewUrl) {
      return;
    }

    setPreviewError("");
    setPreviewLoadingHint("");
    setPreviewReloadToken((prev) => prev + 1);
    startPreviewLoadCycle();
  }

  function getPortFromPreviewUrl(url: string): number | null {
    try {
      const parsed = new URL(url);
      if (parsed.port) {
        const port = Number(parsed.port);
        if (!Number.isInteger(port) || port < 1 || port > 65535) {
          return null;
        }
        return port;
      }

      return parsed.protocol === "https:" ? 443 : 80;
    } catch {
      return null;
    }
  }

  function mergePreviewUrlWithPreferredTarget(baseUrl: string, preferredUrl?: string): string {
    if (!preferredUrl) {
      return baseUrl;
    }

    try {
      const base = new URL(baseUrl);
      const preferred = new URL(preferredUrl);
      const hasSpecificPath = preferred.pathname && preferred.pathname !== "/";
      const hasSuffix = Boolean(preferred.search || preferred.hash);

      if (hasSpecificPath || hasSuffix) {
        base.pathname = preferred.pathname;
        base.search = preferred.search;
        base.hash = preferred.hash;
      }

      return base.toString();
    } catch {
      return baseUrl;
    }
  }

  function startManagedPreviewFromChat(command: string, url: string) {
    const rewritten = resolvePreviewUrl(url);
    const port = extractPreviewPortFromCommand(command) ?? (rewritten ? getPortFromPreviewUrl(rewritten) : null);
    if (!port) {
      const message = "Cannot infer preview port from generated preview command.";
      setPreviewError(message);
      addSystemMessage(message);
      return;
    }

    if (rewritten) {
      setPreviewInputUrl(rewritten);
    }
    setPreviewCommand(normalizeManagedPreviewCommand(command, port));
    setPreviewPort(String(port));
    void startManagedPreview(command, port, rewritten ?? undefined);
  }

  function normalizeManagedPreviewCommand(command: string, port: number): string {
    let normalized = command.trim();
    if (!normalized) {
      return normalized;
    }

    // Keep python http.server commands mobile-accessible by binding all interfaces.
    if (/\bpython3?\s+-m\s+http\.server\b/i.test(normalized)) {
      if (!/\s(?:--bind|-b)\s+/i.test(normalized)) {
        normalized = `${normalized} --bind 0.0.0.0`;
      }

      if (!/\bhttp\.server\s+\d{1,5}\b/i.test(normalized)) {
        normalized = normalized.replace(/\bpython3?\s+-m\s+http\.server\b/i, (match) => `${match} ${port}`);
      }
    }

    return normalized;
  }

  function openPreviewUrlFromChat(url: string) {
    const rewritten = resolvePreviewUrl(url);
    if (!rewritten) {
      const message = "Received invalid preview URL from chat message.";
      setPreviewError(message);
      addSystemMessage(message);
      return;
    }

    const urlChanged = rewritten !== previewUrl;
    setPreviewUrl(rewritten);
    setPreviewInputUrl(rewritten);
    setPreviewError("");
    setPreviewLoadingHint("");
    if (urlChanged) {
      setPreviewLoadedOnce(false);
    }
    setPreviewReloadToken((prev) => prev + 1);
    startPreviewLoadCycle();
    setActiveSide("preview");
  }

  return (
    <SafeAreaProvider>
      <SafeAreaView style={appStyles.root}>
        <View style={appStyles.shell}>
        <Sidebar
          collapsed={sidebarCollapsed}
          activeSide={activeSide}
          visibleTreeRows={visibleTreeRows}
          expandedDirectories={expandedDirectories}
          selectedPath={selectedPath}
          hasPreviewUrl={Boolean(previewUrl)}
          connectionState={connectionState}
          onToggleCollapsed={() => setSidebarCollapsed((prev) => !prev)}
          onToggleDirectory={toggleDirectory}
          onOpenFile={(path) => {
            void openFile(path);
          }}
          onOpenChat={() => setActiveSide("chat")}
          onOpenPreview={() => setActiveSide("preview")}
        />

        <View
          style={[
            appStyles.main,
            !sidebarCollapsed && appStyles.mainExpandedInset,
            sidebarCollapsed && appStyles.mainWithFloatingButton
          ]}
        >
          {activeSide === "chat" ? (
            <ChatPanel
              chatMessages={chatMessages}
              connectionState={connectionState}
              showSettingsBar={sidebarCollapsed}
              commandText={commandText}
              onChangeCommandText={setCommandText}
              onSend={() => {
                void sendAgentCommand();
              }}
              onToggleFolderList={() => setSidebarCollapsed((prev) => !prev)}
              onOpenPreviewUrl={openPreviewUrlFromChat}
              onStartManagedPreview={startManagedPreviewFromChat}
              sending={sending}
              generating={generating}
              sessionReady={Boolean(sessionId)}
            />
          ) : null}

          {activeSide === "files" ? (
            <FilePreviewPanel selectedPath={selectedPath} fileContent={fileContent} />
          ) : null}

          {activeSide === "preview" ? (
            <PreviewPanel
              previewUrl={previewUrl}
              previewInputUrl={previewInputUrl}
              previewCommand={previewCommand}
              previewPort={previewPort}
              previewLoading={previewLoading}
              previewReloadToken={previewReloadToken}
              previewLoadedOnce={previewLoadedOnce}
              previewLoadingHint={previewLoadingHint}
              previewError={previewError}
              sessionReady={Boolean(sessionId)}
              onChangePreviewInputUrl={setPreviewInputUrl}
              onOpenPreviewUrl={() => {
                void openManualPreviewUrl();
              }}
              onRunPreview={() => {
                void runPreview();
              }}
              onReloadPreview={reloadPreview}
              onChangePreviewCommand={setPreviewCommand}
              onChangePreviewPort={setPreviewPort}
              onWebViewLoadStart={() => {
                startPreviewLoadCycle();
              }}
              onWebViewLoadSuccess={() => {
                setPreviewLoadedOnce(true);
                setPreviewLoadingHint("");
                stopPreviewLoadCycle();
              }}
              onWebViewLoadEnd={() => {
                stopPreviewLoadCycle();
              }}
              onWebViewLoadError={(message) => {
                setPreviewError(message);
                stopPreviewLoadCycle();
              }}
            />
          ) : null}
        </View>
        </View>

        {sidebarCollapsed && activeSide !== "chat" ? (
          <Pressable style={appStyles.floatingChatButton} onPress={() => setActiveSide("chat")}>
            <Text style={appStyles.floatingChatButtonText}>Chat</Text>
          </Pressable>
        ) : null}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
