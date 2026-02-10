import type { AssistantBlock, ChatMessage } from "../types";

export function appendWithCap(items: string[], value: string, cap: number): string[] {
  const next = [...items, value];
  return next.slice(Math.max(0, next.length - cap));
}

export function appendAgentMessagesWithMerge(items: string[], values: string[], cap: number): string[] {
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
      const normalizedValue = value.trim();
      const lastText = last ?? "";
      const lastLines = lastText.split("\n");
      const lastLine = (lastLines[lastLines.length - 1] ?? "").trim();

      if (normalizedValue && normalizedValue === lastLine) {
        continue;
      }

      next[next.length - 1] = `${last}\n${value}`.slice(-24_000);
      continue;
    }

    next.push(value.slice(0, 24_000));
  }

  return next.slice(Math.max(0, next.length - cap));
}

export function toChatMessages(agentMessages: string[]): ChatMessage[] {
  return agentMessages.map((line) => {
    if (line.startsWith("You: ")) {
      return { role: "user", text: line.replace(/^You:\s*/, "") };
    }
    if (line.startsWith("Error: ")) {
      return { role: "system", text: line };
    }
    return { role: "assistant", text: line };
  });
}

type FenceToken =
  | { type: "text"; value: string }
  | { type: "fence"; value: string; language: string };

type LineKind =
  | "blank"
  | "separator"
  | "error"
  | "status"
  | "section"
  | "details"
  | "list"
  | "command"
  | "paragraph";

export function parseAssistantBlocks(text: string): AssistantBlock[] {
  const tokens = splitFenceTokens(text);
  const blocks: AssistantBlock[] = [];

  for (const token of tokens) {
    if (token.type === "text") {
      const grouped = groupLinesToBlocks(token.value);
      if (grouped.length > 0) {
        blocks.push(...grouped);
      }
      continue;
    }

    const codeText = token.value.replace(/\r/g, "").trimEnd();
    if (!codeText) {
      continue;
    }

    const previous = blocks[blocks.length - 1];
    const followsEditedFile =
      previous?.kind === "status" &&
      (previous.items ?? [previous.text]).some((item) => /^Edited file\b/i.test(item.trim()));
    const isDiffLanguage = token.language === "diff" || token.language === "patch";
    const isDiff = isDiffLanguage || followsEditedFile || looksLikeDiff(codeText);

    blocks.push({
      kind: isDiff ? "diff" : "code",
      text: codeText,
      meta: token.language || undefined
    });
  }

  const deduped = dedupeAssistantBlocks(blocks);
  if (deduped.length === 0) {
    const fallback = text.trim();
    return [{ kind: "paragraph", text: fallback || text }];
  }

  return deduped;
}

function splitFenceTokens(input: string): FenceToken[] {
  const tokens: FenceToken[] = [];
  const re = /```([^\n`]*)\n?([\s\S]*?)```/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = re.exec(input)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({
        type: "text",
        value: input.slice(lastIndex, match.index)
      });
    }

    tokens.push({
      type: "fence",
      language: (match[1] ?? "").trim().toLowerCase(),
      value: match[2] ?? ""
    });
    lastIndex = re.lastIndex;
  }

  if (lastIndex < input.length) {
    tokens.push({
      type: "text",
      value: input.slice(lastIndex)
    });
  }

  if (tokens.length === 0) {
    return [{ type: "text", value: input }];
  }

  return tokens;
}

function groupLinesToBlocks(input: string): AssistantBlock[] {
  const normalized = input.replace(/\r/g, "");
  if (!normalized.trim()) {
    return [];
  }

  const lines = normalized.split("\n");
  const blocks: AssistantBlock[] = [];

  let paragraphLines: string[] = [];
  let listItems: string[] = [];
  let listOrdered: boolean | null = null;
  let statusLines: string[] = [];
  let errorLines: string[] = [];
  let detailPairs: Array<{ key: string; value: string }> = [];
  let commandLines: string[] = [];

  const flushParagraph = () => {
    if (paragraphLines.length === 0) {
      return;
    }

    const text = paragraphLines.join("\n").trim();
    if (text) {
      blocks.push({ kind: "paragraph", text });
    }
    paragraphLines = [];
  };

  const flushList = () => {
    if (listItems.length === 0) {
      return;
    }

    blocks.push({
      kind: "list",
      text: listItems.join("\n"),
      items: [...listItems],
      ordered: listOrdered ?? false
    });
    listItems = [];
    listOrdered = null;
  };

  const flushStatus = () => {
    if (statusLines.length === 0) {
      return;
    }

    blocks.push({
      kind: "status",
      text: statusLines.join("\n"),
      items: [...statusLines]
    });
    statusLines = [];
  };

  const flushError = () => {
    if (errorLines.length === 0) {
      return;
    }

    blocks.push({
      kind: "error",
      text: errorLines.join("\n")
    });
    errorLines = [];
  };

  const flushDetails = () => {
    if (detailPairs.length === 0) {
      return;
    }

    blocks.push({
      kind: "details",
      text: detailPairs.map((pair) => `${pair.key}: ${pair.value}`).join("\n"),
      pairs: [...detailPairs]
    });
    detailPairs = [];
  };

  const flushCommand = () => {
    if (commandLines.length === 0) {
      return;
    }

    blocks.push({
      kind: "code",
      text: commandLines.join("\n"),
      meta: "command"
    });
    commandLines = [];
  };

  for (const rawLine of lines) {
    const trimmedLine = rawLine.trim();
    const lineKind = classifyLine(trimmedLine);

    if (lineKind === "blank" || lineKind === "separator") {
      flushParagraph();
      flushList();
      flushStatus();
      flushError();
      flushDetails();
      flushCommand();
      continue;
    }

    if (lineKind === "error") {
      flushParagraph();
      flushList();
      flushStatus();
      flushDetails();
      flushCommand();
      errorLines.push(trimmedLine);
      continue;
    }

    if (lineKind === "status") {
      flushParagraph();
      flushList();
      flushError();
      flushDetails();
      flushCommand();
      statusLines.push(trimmedLine);
      continue;
    }

    if (lineKind === "section") {
      flushParagraph();
      flushList();
      flushStatus();
      flushError();
      flushDetails();
      flushCommand();
      const title = toSectionTitle(trimmedLine);
      blocks.push({
        kind: "section",
        text: title,
        title
      });
      continue;
    }

    if (lineKind === "details") {
      flushParagraph();
      flushList();
      flushStatus();
      flushError();
      flushCommand();
      const pair = parseDetailLine(trimmedLine);
      if (pair) {
        detailPairs.push(pair);
      }
      continue;
    }

    if (lineKind === "list") {
      flushParagraph();
      flushStatus();
      flushError();
      flushDetails();
      flushCommand();

      const isOrdered = /^\d+\.\s+/.test(trimmedLine);
      const item = trimmedLine.replace(/^([-*]|\d+\.)\s+/, "").trim();
      if (!item) {
        continue;
      }

      if (listItems.length > 0 && listOrdered !== isOrdered) {
        flushList();
      }

      if (listItems.length === 0) {
        listOrdered = isOrdered;
      }

      listItems.push(item);
      continue;
    }

    if (lineKind === "command") {
      flushParagraph();
      flushList();
      flushStatus();
      flushError();
      flushDetails();
      commandLines.push(rawLine.trimEnd());
      continue;
    }

    flushList();
    flushStatus();
    flushError();
    flushDetails();
    flushCommand();
    paragraphLines.push(rawLine.trimEnd());
  }

  flushParagraph();
  flushList();
  flushStatus();
  flushError();
  flushDetails();
  flushCommand();

  return blocks;
}

function classifyLine(line: string): LineKind {
  if (!line) {
    return "blank";
  }

  if (/^-{3,}$/.test(line)) {
    return "separator";
  }

  if (/^Error:\s*/.test(line)) {
    return "error";
  }

  if (
    /^(Explored |Ran |Worked for |Edited file\b)/.test(line) ||
    /\b(succeeded|failed|completed|applied)\b.*\b\d+ms\b/i.test(line)
  ) {
    return "status";
  }

  if (isRoleSectionLine(line) || /^\*\*[^*].+\*\*$/.test(line) || /^[A-Za-z][\w\s()./_-]{0,80}:\s*$/.test(line)) {
    return "section";
  }

  if (isDetailLine(line)) {
    return "details";
  }

  if (/^([-*]|\d+\.)\s+/.test(line)) {
    return "list";
  }

  if (isCommandLine(line)) {
    return "command";
  }

  return "paragraph";
}

function isRoleSectionLine(line: string): boolean {
  return /^(user|assistant|codex|system|thinking|analysis|exec|tool|tools|plan)$/i.test(line.trim());
}

function toSectionTitle(line: string): string {
  let normalized = line.trim();
  if (/^\*\*[^*].+\*\*$/.test(normalized)) {
    normalized = normalized.replace(/^\*\*(.+)\*\*$/, "$1");
  }
  normalized = normalized.replace(/:\s*$/, "").trim();

  const aliasMap: Record<string, string> = {
    user: "User",
    assistant: "Assistant",
    codex: "Codex",
    system: "System",
    thinking: "Thinking",
    analysis: "Analysis",
    exec: "Exec",
    tool: "Tool",
    tools: "Tools",
    plan: "Plan"
  };

  return aliasMap[normalized.toLowerCase()] ?? normalized;
}

function isDetailLine(line: string): boolean {
  return parseDetailLine(line) !== null;
}

function parseDetailLine(line: string): { key: string; value: string } | null {
  const match = line.match(/^([A-Za-z][A-Za-z0-9 _/.-]{1,40}):\s*(.+)$/);
  if (!match) {
    return null;
  }

  return {
    key: match[1].trim(),
    value: match[2].trim()
  };
}

function isCommandLine(line: string): boolean {
  return /^(\$ |\/|npm |npx |node |pnpm |yarn |python |python3 |pip |git |bash |sh |zsh |uv |cargo )/.test(
    line
  );
}

function looksLikeDiff(codeText: string): boolean {
  const lines = codeText.split("\n").slice(0, 200);
  let score = 0;
  let plusLines = 0;
  let minusLines = 0;

  for (const line of lines) {
    if (/^diff --git\b/.test(line)) {
      score += 3;
      continue;
    }
    if (/^index\s+[0-9a-f]{4,}\.\.[0-9a-f]{4,}/i.test(line)) {
      score += 2;
      continue;
    }
    if (/^@@/.test(line)) {
      score += 3;
      continue;
    }
    if (/^(--- |\+\+\+ )/.test(line)) {
      score += 2;
      continue;
    }
    if (/^\+[^+]/.test(line)) {
      score += 1;
      plusLines += 1;
      continue;
    }
    if (/^-[^-]/.test(line)) {
      score += 1;
      minusLines += 1;
    }
  }

  return score >= 4 || (score >= 2 && plusLines > 0 && minusLines > 0);
}

function dedupeAssistantBlocks(blocks: AssistantBlock[]): AssistantBlock[] {
  if (blocks.length < 2) {
    return blocks;
  }

  let current = collapseConsecutiveDuplicateBlocks(blocks);
  let changed = true;
  let guard = 0;

  while (changed && guard < 3) {
    guard += 1;
    const collapsed = collapseAdjacentRepeatedGroups(current);
    const compact = collapseConsecutiveDuplicateBlocks(collapsed);
    changed = compact.length !== current.length;
    current = compact;
  }

  return current;
}

function collapseConsecutiveDuplicateBlocks(blocks: AssistantBlock[]): AssistantBlock[] {
  const out: AssistantBlock[] = [];

  for (const block of blocks) {
    const previous = out[out.length - 1];
    if (previous && areBlocksEqual(previous, block)) {
      continue;
    }
    out.push(block);
  }

  return out;
}

function collapseAdjacentRepeatedGroups(blocks: AssistantBlock[]): AssistantBlock[] {
  const out: AssistantBlock[] = [];
  let idx = 0;

  while (idx < blocks.length) {
    const maxLen = Math.min(12, Math.floor((blocks.length - idx) / 2));
    let matchedLength = 0;

    for (let len = maxLen; len >= 1; len -= 1) {
      if (areBlockRangesEqual(blocks, idx, idx + len, len)) {
        matchedLength = len;
        break;
      }
    }

    if (matchedLength > 0) {
      out.push(...blocks.slice(idx, idx + matchedLength));
      idx += matchedLength * 2;
      continue;
    }

    out.push(blocks[idx]);
    idx += 1;
  }

  return out;
}

function areBlockRangesEqual(blocks: AssistantBlock[], leftStart: number, rightStart: number, len: number): boolean {
  for (let i = 0; i < len; i += 1) {
    if (!areBlocksEqual(blocks[leftStart + i], blocks[rightStart + i])) {
      return false;
    }
  }

  return true;
}

function areBlocksEqual(a: AssistantBlock, b: AssistantBlock): boolean {
  return blockSignature(a) === blockSignature(b);
}

function blockSignature(block: AssistantBlock): string {
  const text = normalizeBlockText(block.text);
  const items = (block.items ?? []).map((item) => normalizeBlockText(item)).join("\u241E");
  const pairs = (block.pairs ?? [])
    .map((pair) => `${normalizeBlockText(pair.key)}:${normalizeBlockText(pair.value)}`)
    .join("\u241E");

  return [
    block.kind,
    normalizeBlockText(block.title ?? ""),
    normalizeBlockText(block.meta ?? ""),
    block.ordered ? "1" : "0",
    text,
    items,
    pairs
  ].join("\u241F");
}

function normalizeBlockText(input: string): string {
  return input
    .replace(/\r/g, "")
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .trim();
}
