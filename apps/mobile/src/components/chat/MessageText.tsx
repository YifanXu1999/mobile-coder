import { Fragment } from "react";
import { Text } from "react-native";

type MessageTone = "default" | "inverse" | "muted" | "danger";

type MessageTextProps = {
  text: string;
  tone?: MessageTone;
  className?: string;
};

const toneTextClass: Record<MessageTone, string> = {
  default: "text-[#273244]",
  inverse: "text-white",
  muted: "text-[#4b5565]",
  danger: "text-[#9f1239]"
};

const toneInlineClass: Record<MessageTone, string> = {
  default: "bg-[#e5eaf2] text-[#1f2937]",
  inverse: "bg-[#1f2937] text-[#f8fafc]",
  muted: "bg-[#eef2f7] text-[#334155]",
  danger: "bg-[#ffe4e6] text-[#9f1239]"
};

export function MessageText({ text, tone = "default", className }: MessageTextProps) {
  const lines = text.split("\n");

  return (
    <Text className={`${toneTextClass[tone]} text-[16px] leading-7 ${className ?? ""}`.trim()}>
      {lines.map((line, lineIdx) => (
        <Fragment key={`line-${lineIdx}`}>
          {lineIdx > 0 ? "\n" : null}
          {renderInlineCode(line, tone, lineIdx)}
        </Fragment>
      ))}
    </Text>
  );
}

function renderInlineCode(line: string, tone: MessageTone, lineIdx: number) {
  const parts = line.split(/(`[^`]+`)/g);

  return parts.flatMap((part, partIdx) => {
    const isInlineCode = part.startsWith("`") && part.endsWith("`") && part.length > 1;
    if (!isInlineCode) {
      return renderInlineBold(part, lineIdx, partIdx);
    }

    return (
      <Text
        key={`code-${lineIdx}-${partIdx}`}
        className={`${toneInlineClass[tone]} rounded px-1.5 py-0.5 font-mono text-[13px]`}
      >
        {part.slice(1, -1)}
      </Text>
    );
  });
}

function renderInlineBold(textPart: string, lineIdx: number, partIdx: number) {
  const boldParts = textPart.split(/(\*\*[^*]+\*\*)/g);

  return boldParts.map((boldPart, boldIdx) => {
    const isBold = boldPart.startsWith("**") && boldPart.endsWith("**") && boldPart.length > 4;
    if (!isBold) {
      return <Fragment key={`txt-${lineIdx}-${partIdx}-${boldIdx}`}>{boldPart}</Fragment>;
    }

    return (
      <Text key={`bold-${lineIdx}-${partIdx}-${boldIdx}`} className="font-semibold">
        {boldPart.slice(2, -2)}
      </Text>
    );
  });
}
