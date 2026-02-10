import { useRef } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View
} from "react-native";
import type { ChatMessage, ConnectionState } from "../types";
import { parseAssistantBlocks } from "../utils/chat";
import { extractHttpUrls, extractPreviewBootstrapCommand } from "../utils/preview";
import { AssistantMessageBlocks } from "./chat/AssistantMessageBlocks";
import { MessageText } from "./chat/MessageText";

type ChatPanelProps = {
  chatMessages: ChatMessage[];
  connectionState: ConnectionState;
  showSettingsBar: boolean;
  commandText: string;
  onChangeCommandText: (value: string) => void;
  onSend: () => void;
  onToggleFolderList: () => void;
  onOpenPreviewUrl: (url: string) => void;
  onStartManagedPreview: (command: string, url: string) => void;
  sending: boolean;
  generating: boolean;
  sessionReady: boolean;
};

export function ChatPanel({
  chatMessages,
  connectionState,
  showSettingsBar,
  commandText,
  onChangeCommandText,
  onSend,
  onToggleFolderList,
  onOpenPreviewUrl,
  onStartManagedPreview,
  sending,
  generating,
  sessionReady
}: ChatPanelProps) {
  const chatScrollRef = useRef<ScrollView>(null);
  const showEmptyState = chatMessages.length === 0;
  const busy = sending || generating;

  return (
    <KeyboardAvoidingView
      className="flex-1 bg-[#f3f5f9] px-3 pt-2"
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      keyboardVerticalOffset={Platform.OS === "ios" ? 16 : 0}
    >
      {showSettingsBar ? (
        <View className="mb-3 flex-row items-center justify-between">
          <View className="flex-row items-center gap-2">
            <Pressable className="h-10 w-10 items-center justify-center rounded-full bg-white" onPress={onToggleFolderList}>
              <Text className="text-[20px] font-semibold text-[#111827]">☰</Text>
            </Pressable>
            <View className="rounded-full bg-white px-4 py-2">
              <Text className="text-[15px] font-semibold text-[#111827]">Codex</Text>
            </View>
          </View>

          <View className="rounded-full bg-[#e8f3ec] px-3 py-1.5">
            <Text className="text-[11px] font-semibold text-[#166534]">
              {connectionState === "connected" ? "ONLINE" : "OFFLINE"}
            </Text>
          </View>
        </View>
      ) : null}

      <ScrollView
        ref={chatScrollRef}
        className="flex-1"
        contentContainerStyle={{ paddingBottom: 18, gap: 12 }}
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={() => chatScrollRef.current?.scrollToEnd({ animated: true })}
      >
        {showEmptyState ? (
          <View className="rounded-2xl border border-[#d9e0ec] bg-white p-4">
            <Text className="text-[18px] font-semibold text-[#202939]">Ready</Text>
            <Text className="mt-2 text-[15px] leading-6 text-[#4b5565]">
              Ask for edits, debugging, refactors, or architecture changes. I will show progress and applied diffs.
            </Text>
          </View>
        ) : null}

        {chatMessages.map((message, idx) => {
          const isUser = message.role === "user";
          const isSystem = message.role === "system";
          const roleLabel = isUser ? "You" : isSystem ? "System" : "Codex";
          const messageBlocks = !isUser && !isSystem ? parseAssistantBlocks(message.text) : [];
          const messagePreviewUrl = !isUser && !isSystem ? extractHttpUrls(message.text)[0] : undefined;
          const messagePreviewCommand =
            !isUser && !isSystem ? (extractPreviewBootstrapCommand(message.text) ?? undefined) : undefined;

          return (
            <View key={`${idx}-${message.text.slice(0, 24)}`} className={isUser ? "items-end" : "items-start"}>
              <View className={isUser ? "max-w-[92%]" : "w-full max-w-[98%]"}>
                <Text className="mb-1 text-[11px] font-semibold uppercase tracking-[0.7px] text-[#7b8799]">
                  {roleLabel}
                </Text>

                {isUser ? (
                  <View className="rounded-2xl border border-[#0f172a] bg-[#0f172a] px-4 py-3">
                    <MessageText text={message.text} tone="inverse" />
                  </View>
                ) : null}

                {isSystem ? (
                  <View className="rounded-2xl border border-[#fecaca] bg-[#fff1f2] px-4 py-3">
                    <MessageText text={message.text} tone="danger" />
                  </View>
                ) : null}

                {!isUser && !isSystem ? (
                  <AssistantMessageBlocks
                    blocks={messageBlocks}
                    onOpenPreviewUrl={onOpenPreviewUrl}
                    messagePreviewUrl={messagePreviewUrl}
                    messagePreviewCommand={messagePreviewCommand}
                    onStartManagedPreview={onStartManagedPreview}
                  />
                ) : null}
              </View>
            </View>
          );
        })}
      </ScrollView>

      <View className="mb-2 mt-2 rounded-2xl border border-[#d9e0ec] bg-white p-2">
        <TextInput
          className="max-h-32 min-h-[26px] px-1 py-1 text-[16px] leading-6 text-[#111827]"
          value={commandText}
          onChangeText={onChangeCommandText}
          placeholder="Message Codex..."
          placeholderTextColor="#8a94a6"
          editable={sessionReady}
          multiline
          returnKeyType="send"
          onSubmitEditing={() => {
            onSend();
          }}
        />

        <View className="mt-2 flex-row justify-end">
          <Pressable
            className={`rounded-xl px-4 py-2 ${busy || !sessionReady ? "bg-[#64748b]" : "bg-[#0f172a]"}`}
            onPress={onSend}
            disabled={busy || !sessionReady}
          >
            <View className="flex-row items-center gap-2">
              {busy ? <ActivityIndicator size="small" color="#ffffff" /> : null}
              <Text className="text-[14px] font-semibold text-white">
                {sending ? "Sending..." : generating ? "Generating..." : "Send"}
              </Text>
            </View>
          </Pressable>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}
