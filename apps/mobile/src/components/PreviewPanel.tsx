import { useMemo } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  Text,
  TextInput,
  View
} from "react-native";
import { WebView } from "react-native-webview";

type PreviewPanelProps = {
  previewUrl: string;
  previewInputUrl: string;
  previewCommand: string;
  previewPort: string;
  previewLoading: boolean;
  previewReloadToken: number;
  previewLoadedOnce: boolean;
  previewLoadingHint: string;
  previewError: string;
  sessionReady: boolean;
  onChangePreviewInputUrl: (value: string) => void;
  onOpenPreviewUrl: () => void;
  onRunPreview: () => void;
  onReloadPreview: () => void;
  onChangePreviewCommand: (value: string) => void;
  onChangePreviewPort: (value: string) => void;
  onWebViewLoadStart: () => void;
  onWebViewLoadSuccess: () => void;
  onWebViewLoadEnd: () => void;
  onWebViewLoadError: (message: string) => void;
};

export function PreviewPanel({
  previewUrl,
  previewInputUrl,
  previewCommand,
  previewPort,
  previewLoading,
  previewReloadToken,
  previewLoadedOnce,
  previewLoadingHint,
  previewError,
  sessionReady,
  onChangePreviewInputUrl,
  onOpenPreviewUrl,
  onRunPreview,
  onReloadPreview,
  onChangePreviewCommand,
  onChangePreviewPort,
  onWebViewLoadStart,
  onWebViewLoadSuccess,
  onWebViewLoadEnd,
  onWebViewLoadError
}: PreviewPanelProps) {
  const hasCommand = previewCommand.trim().length > 0;
  const runButtonLabel = hasCommand ? "Run + Preview" : "Open Preview";
  const runButtonDisabled = hasCommand && !sessionReady;
  const showBlockingOverlay = previewLoading && !previewLoadedOnce;
  const previewSource = useMemo(() => ({ uri: previewUrl }), [previewUrl]);

  return (
    <KeyboardAvoidingView
      className="flex-1 bg-[#f3f5f9] px-3 pt-2"
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      keyboardVerticalOffset={Platform.OS === "ios" ? 16 : 0}
    >
      <View className="mb-2 rounded-2xl border border-[#d9e0ec] bg-white p-3">
        <Text className="text-[16px] font-semibold text-[#202939]">Web Preview</Text>

        <Text className="mt-2 text-[11px] font-semibold uppercase tracking-[0.7px] text-[#6b7280]">Open URL</Text>
        <View className="mt-1 flex-row items-center gap-2">
          <TextInput
            className="flex-1 rounded-xl border border-[#dbe3f2] bg-[#f8fbff] px-3 py-2 text-[14px] text-[#1f2937]"
            value={previewInputUrl}
            onChangeText={onChangePreviewInputUrl}
            placeholder="http://localhost:3000"
            placeholderTextColor="#95a1b4"
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            returnKeyType="go"
            onSubmitEditing={() => {
              onOpenPreviewUrl();
            }}
          />
          <Pressable className="rounded-xl bg-[#0f172a] px-3 py-2" onPress={onOpenPreviewUrl}>
            <Text className="text-[13px] font-semibold text-white">Open</Text>
          </Pressable>
        </View>

        <Text className="mt-3 text-[11px] font-semibold uppercase tracking-[0.7px] text-[#6b7280]">
          Managed Preview
        </Text>
        <View className="mt-1 gap-2">
          <TextInput
            className="rounded-xl border border-[#dbe3f2] bg-[#f8fbff] px-3 py-2 text-[14px] text-[#1f2937]"
            value={previewCommand}
            onChangeText={onChangePreviewCommand}
            placeholder="npm run dev -- --host 0.0.0.0 --port 3000"
            placeholderTextColor="#95a1b4"
            autoCapitalize="none"
            autoCorrect={false}
            editable={sessionReady}
          />

          <View className="flex-row items-center gap-2">
            <TextInput
              className="w-24 rounded-xl border border-[#dbe3f2] bg-[#f8fbff] px-3 py-2 text-[14px] text-[#1f2937]"
              value={previewPort}
              onChangeText={onChangePreviewPort}
              placeholder="3000"
              placeholderTextColor="#95a1b4"
              keyboardType="number-pad"
              editable={sessionReady}
            />
            <Pressable
              className={`rounded-xl px-3 py-2 ${runButtonDisabled ? "bg-[#94a3b8]" : "bg-[#2563eb]"}`}
              disabled={runButtonDisabled}
              onPress={onRunPreview}
            >
              <Text className="text-[13px] font-semibold text-white">{runButtonLabel}</Text>
            </Pressable>
          </View>
        </View>

        {previewError ? (
          <View className="mt-3 rounded-xl border border-[#fecaca] bg-[#fff1f2] px-3 py-2">
            <Text className="text-[13px] text-[#9f1239]">{previewError}</Text>
          </View>
        ) : null}
      </View>

      <View className="flex-1 overflow-hidden rounded-2xl border border-[#d9e0ec] bg-white">
        {previewUrl ? (
          <>
            <View className="flex-row items-center border-b border-[#e2e8f0] px-3 py-2">
              <Text className="flex-1 pr-2 text-[12px] text-[#475569]" numberOfLines={1}>
                {previewUrl}
              </Text>
              {previewLoading && previewLoadedOnce ? (
                <View className="mr-2 flex-row items-center gap-1">
                  <ActivityIndicator size="small" color="#1d4ed8" />
                  <Text className="text-[11px] text-[#334155]">Refreshing...</Text>
                </View>
              ) : null}
              <Pressable
                className="rounded-lg border border-[#dbe3f2] bg-[#f8fafc] px-2.5 py-1.5"
                onPress={onReloadPreview}
              >
                <Text className="text-[12px] font-semibold text-[#334155]">Reload</Text>
              </Pressable>
            </View>
            {previewLoadingHint ? (
              <View className="border-b border-[#e2e8f0] bg-[#fffbe8] px-3 py-1.5">
                <Text className="text-[11px] text-[#92400e]">{previewLoadingHint}</Text>
              </View>
            ) : null}

            <View className="flex-1">
              <WebView
                key={`${previewUrl}:${previewReloadToken}`}
                source={previewSource}
                onLoadStart={onWebViewLoadStart}
                onLoad={onWebViewLoadSuccess}
                onLoadEnd={onWebViewLoadEnd}
                onLoadProgress={({ nativeEvent }) => {
                  if (nativeEvent.progress >= 0.95) {
                    onWebViewLoadEnd();
                  }
                }}
                onError={({ nativeEvent }) => {
                  onWebViewLoadError(nativeEvent.description || "Failed to load preview");
                }}
              />

              {showBlockingOverlay ? (
                <View className="absolute inset-0 items-center justify-center bg-white/70">
                  <ActivityIndicator size="small" color="#1d4ed8" />
                  <Text className="mt-2 text-[12px] text-[#334155]">Loading preview...</Text>
                </View>
              ) : null}
            </View>
          </>
        ) : (
          <View className="flex-1 items-center justify-center px-6">
            <Text className="text-[16px] font-semibold text-[#1f2937]">No preview loaded</Text>
            <Text className="mt-2 text-center text-[14px] leading-6 text-[#64748b]">
              Open a URL directly or start a managed preview command.
            </Text>
          </View>
        )}
      </View>
    </KeyboardAvoidingView>
  );
}
