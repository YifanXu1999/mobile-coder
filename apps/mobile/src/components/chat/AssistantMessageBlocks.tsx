import { Pressable, Text, View } from "react-native";
import type { AssistantBlock } from "../../types";
import { extractHttpUrls } from "../../utils/preview";
import { MessageText } from "./MessageText";

type AssistantMessageBlocksProps = {
  blocks: AssistantBlock[];
  onOpenPreviewUrl?: (url: string) => void;
  messagePreviewUrl?: string;
  messagePreviewCommand?: string;
  onStartManagedPreview?: (command: string, url: string) => void;
};

export function AssistantMessageBlocks({
  blocks,
  onOpenPreviewUrl,
  messagePreviewUrl,
  messagePreviewCommand,
  onStartManagedPreview
}: AssistantMessageBlocksProps) {
  const previewAction = renderMessagePreviewAction(
    blocks,
    onOpenPreviewUrl,
    messagePreviewUrl,
    messagePreviewCommand,
    onStartManagedPreview
  );

  return (
    <View className="gap-2.5">
      {blocks.map((block, idx) => (
        <View key={`${idx}-${block.kind}`}>
          <AssistantBlockCard block={block} />
        </View>
      ))}
      {previewAction}
    </View>
  );
}

function AssistantBlockCard({ block }: { block: AssistantBlock }) {
  if (block.kind === "status") {
    const items = getStatusItems(block);
    return (
      <View className="rounded-xl border border-[#dbe3f2] bg-[#f8fafe] px-2.5 py-2">
        <View className="flex-row flex-wrap gap-1.5">
          {items.map((item, idx) => (
            <View key={`${idx}-${item.slice(0, 16)}`} className="rounded-full border border-[#d1d9e8] bg-[#edf2fb] px-2.5 py-1">
              <Text className="text-[11px] font-semibold text-[#465876]">{item}</Text>
            </View>
          ))}
        </View>
      </View>
    );
  }

  if (block.kind === "section") {
    return (
      <View className="flex-row items-center gap-2 px-0.5 py-0.5">
        <Text className="text-[11px] font-semibold uppercase tracking-[1.1px] text-[#63728a]">
          {block.title ?? block.text}
        </Text>
        <View className="h-[1px] flex-1 bg-[#dbe3f2]" />
      </View>
    );
  }

  if (block.kind === "list") {
    const items = block.items ?? [];
    return (
      <View className="rounded-xl border border-[#d9e0ec] bg-white px-3.5 py-3">
        <View className="gap-1.5">
          {items.map((item, idx) => (
            <View key={`${idx}-${item.slice(0, 16)}`} className="flex-row items-start">
              <Text className="mr-2 w-4 text-right text-[14px] font-semibold text-[#4b5565]">
                {block.ordered ? `${idx + 1}.` : "-"}
              </Text>
              <View className="flex-1">
                <MessageText text={item} tone="default" className="text-[15px] leading-6" />
              </View>
            </View>
          ))}
        </View>
      </View>
    );
  }

  if (block.kind === "details") {
    const pairs = block.pairs ?? [];
    return (
      <View className="rounded-xl border border-[#d9e2f0] bg-[#f8fbff] px-3.5 py-2.5">
        <View className="gap-2">
          {pairs.map((pair, idx) => (
            <View key={`${pair.key}-${idx}`} className="flex-row items-start">
              <Text className="w-24 pr-2 text-[11px] font-semibold uppercase tracking-[0.6px] text-[#66788f]">
                {pair.key}
              </Text>
              <View className="flex-1">
                <MessageText text={pair.value} tone="default" className="text-[14px] leading-6 text-[#1f2f44]" />
              </View>
            </View>
          ))}
        </View>
      </View>
    );
  }

  if (block.kind === "code") {
    return (
      <View className="rounded-xl border border-[#1e293b] bg-[#0b1220] px-3 py-2.5">
        {block.meta ? (
          <Text className="mb-1 text-[10px] font-semibold uppercase tracking-[0.6px] text-[#93a7c8]">
            {block.meta}
          </Text>
        ) : null}
        <Text className="font-mono text-[12px] leading-5 text-[#e2e8f0]">{block.text}</Text>
      </View>
    );
  }

  if (block.kind === "diff") {
    return (
      <View className="rounded-xl border border-[#243b53] bg-[#0f172a] px-3 py-2.5">
        <Text className="mb-2 text-[10px] font-semibold uppercase tracking-[0.7px] text-[#93a7c8]">
          Edited file
        </Text>
        <View>
          {block.text.split("\n").map((line, idx) => (
            <Text key={`${idx}-${line.slice(0, 20)}`} className={`font-mono text-[12px] leading-5 ${diffLineClass(line)}`}>
              {line || " "}
            </Text>
          ))}
        </View>
      </View>
    );
  }

  if (block.kind === "error") {
    return (
      <View className="rounded-xl border border-[#fecaca] bg-[#fff1f2] px-3.5 py-3">
        <MessageText text={block.text} tone="danger" />
      </View>
    );
  }

  return (
    <View className="rounded-xl border border-[#d9e0ec] bg-white px-3.5 py-3">
      <MessageText text={block.text} tone="default" />
    </View>
  );
}

function getStatusItems(block: AssistantBlock): string[] {
  if (block.items && block.items.length > 0) {
    return block.items;
  }

  return block.text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

function diffLineClass(line: string): string {
  if (/^\+[^+]/.test(line)) {
    return "text-[#86efac]";
  }
  if (/^-[^-]/.test(line)) {
    return "text-[#fca5a5]";
  }
  if (/^@@/.test(line)) {
    return "text-[#fcd34d]";
  }
  if (/^(diff --git|index |--- |\+\+\+ )/.test(line)) {
    return "text-[#93c5fd]";
  }
  return "text-[#d1d5db]";
}

function renderMessagePreviewAction(
  blocks: AssistantBlock[],
  onOpenPreviewUrl?: (url: string) => void,
  messagePreviewUrl?: string,
  messagePreviewCommand?: string,
  onStartManagedPreview?: (command: string, url: string) => void
) {
  const target = messagePreviewUrl ?? blocks.flatMap((block) => extractHttpUrls(block.text)).find(Boolean);
  if (!target) {
    return null;
  }

  const managedCommand = messagePreviewCommand?.trim();
  const canOpenDirect = Boolean(onOpenPreviewUrl);
  const canStartManaged = Boolean(managedCommand && onStartManagedPreview);
  if (!canOpenDirect && !canStartManaged) {
    return null;
  }

  const className = canStartManaged
    ? "self-start rounded-lg border border-[#bbf7d0] bg-[#ecfdf5] px-2.5 py-1.5"
    : "self-start rounded-lg border border-[#bfdbfe] bg-[#eff6ff] px-2.5 py-1.5";
  const textClassName = canStartManaged
    ? "text-[12px] font-semibold text-[#15803d]"
    : "text-[12px] font-semibold text-[#1d4ed8]";
  const label = canStartManaged ? "Run + Preview" : "Open Preview";

  return (
    <View className="mt-1">
      <Pressable
        className={className}
        onPress={() => {
          if (canStartManaged && managedCommand) {
            onStartManagedPreview?.(managedCommand, target);
            return;
          }
          onOpenPreviewUrl?.(target);
        }}
      >
        <Text className={textClassName}>{label}</Text>
      </Pressable>
    </View>
  );
}
