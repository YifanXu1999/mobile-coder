import { Pressable, ScrollView, Text, View } from "react-native";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { ConnectionState, SideKey, TreeRow } from "../types";

type SidebarProps = {
  collapsed: boolean;
  activeSide: SideKey;
  visibleTreeRows: TreeRow[];
  expandedDirectories: Set<string>;
  selectedPath: string;
  hasPreviewUrl: boolean;
  connectionState: ConnectionState;
  onToggleCollapsed: () => void;
  onToggleDirectory: (path: string) => void;
  onOpenFile: (path: string) => void;
  onOpenChat: () => void;
  onOpenPreview: () => void;
};

export function Sidebar({
  collapsed,
  activeSide,
  visibleTreeRows,
  expandedDirectories,
  selectedPath,
  hasPreviewUrl,
  connectionState,
  onToggleCollapsed,
  onToggleDirectory,
  onOpenFile,
  onOpenChat,
  onOpenPreview
}: SidebarProps) {
  const insets = useSafeAreaInsets();
  const topInsetPadding = Math.max(10, insets.top) + 6;

  function fileIconMeta(name: string, isDirectory: boolean): { icon: string; color: string } {
    if (isDirectory) {
      return { icon: "folder", color: "#e5c07b" };
    }

    const lower = name.toLowerCase();
    if (lower.endsWith(".ts") || lower.endsWith(".tsx")) {
      return { icon: "language-typescript", color: "#519aba" };
    }
    if (lower.endsWith(".js") || lower.endsWith(".jsx")) {
      return { icon: "language-javascript", color: "#cbcb41" };
    }
    if (lower.endsWith(".json")) {
      return { icon: "code-json", color: "#cbcb41" };
    }
    if (lower.endsWith(".md")) {
      return { icon: "language-markdown", color: "#519aba" };
    }
    if (lower.endsWith(".py")) {
      return { icon: "language-python", color: "#3572a5" };
    }
    if (lower.endsWith(".html")) {
      return { icon: "language-html5", color: "#e37933" };
    }
    if (lower.endsWith(".css")) {
      return { icon: "language-css3", color: "#42a5f5" };
    }

    return { icon: "file-outline", color: "#9da5b4" };
  }

  return (
    <View
      style={{ paddingTop: topInsetPadding }}
      className={
        collapsed
          ? "absolute left-0 top-0 bottom-0 z-30 w-9 bg-transparent px-1 pb-2.5"
          : "w-44 border-r border-[#2d2d30] bg-[#1e1e1e] px-1.5 pb-2.5"
      }
    >
      {!collapsed ? (
        <>
          <View className="mb-2 flex-row items-center justify-between px-1">
            <Text className="text-[10px] font-semibold tracking-[1px] text-[#8c8c8c]">EXPLORER</Text>
            <Pressable
              className="h-8 w-8 items-center justify-center rounded bg-[#2a2d2e]"
              hitSlop={8}
              onPress={onToggleCollapsed}
            >
              <Ionicons name="chevron-back" size={16} color="#c5c5c5" />
            </Pressable>
          </View>

          <ScrollView className="flex-1">
            {visibleTreeRows
              .filter((node) => !(node.depth === 0 && node.kind === "directory"))
              .map((node) => {
              const isDirectory = node.kind === "directory";
              const isExpanded = node.depth === 0 || expandedDirectories.has(node.path);
              const displayDepth = Math.max(0, node.depth - 1);
              const isActiveFile = selectedPath === node.path && !isDirectory;
              const meta = fileIconMeta(node.name, isDirectory);

              return (
                <Pressable
                  key={node.path}
                  className={`min-h-7 justify-center rounded-[3px] px-1.5 ${
                    isActiveFile ? "bg-[#37373d]" : "bg-transparent"
                  }`}
                  style={{ paddingLeft: 6 + displayDepth * 12 }}
                  onPress={() => {
                    if (isDirectory) {
                      onToggleDirectory(node.path);
                    } else {
                      onOpenFile(node.path);
                    }
                  }}
                >
                  <View className="flex-row items-center">
                    {isDirectory ? (
                      <Ionicons
                        name={isExpanded ? "chevron-down" : "chevron-forward"}
                        size={12}
                        color="#8c8c8c"
                        style={{ marginRight: 4 }}
                      />
                    ) : (
                      <View style={{ width: 12, marginRight: 4 }} />
                    )}
                    <MaterialCommunityIcons
                      name={meta.icon as never}
                      size={15}
                      color={meta.color}
                      style={{ marginRight: 6 }}
                    />
                    <Text
                      className={`text-[12px] ${isDirectory ? "font-semibold text-[#cccccc]" : "text-[#d4d4d4]"}`}
                      numberOfLines={1}
                      ellipsizeMode="tail"
                    >
                      {node.name}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </ScrollView>

          <View className="mt-2 items-center gap-2 pb-1">
            <View className="flex-row items-center gap-2">
              {activeSide !== "chat" ? (
                <Pressable className="min-w-[74px] items-center rounded-full bg-[#0e639c] px-3 py-2" onPress={onOpenChat}>
                  <Text className="text-[13px] font-bold text-white">Chat</Text>
                </Pressable>
              ) : null}

              {activeSide !== "preview" ? (
                <Pressable
                  className={`min-w-[74px] items-center rounded-full px-3 py-2 ${
                    hasPreviewUrl ? "bg-[#2563eb]" : "bg-[#334155]"
                  }`}
                  onPress={onOpenPreview}
                >
                  <Text className="text-[13px] font-bold text-white">Preview</Text>
                </Pressable>
              ) : null}
            </View>
            <Text className="text-[11px] text-[#8c8c8c]">
              {connectionState === "connected" ? "Online" : "Offline"}
            </Text>
          </View>
        </>
      ) : null}
    </View>
  );
}
