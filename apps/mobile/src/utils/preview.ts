export function normalizePreviewUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }

  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;

  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function rewriteLoopbackToOrchestratorHost(url: string, orchestratorUrl: string): string {
  try {
    const preview = new URL(url);
    const orchestrator = new URL(orchestratorUrl);
    const host = preview.hostname.toLowerCase();

    if (host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "0.0.0.0") {
      preview.hostname = orchestrator.hostname;
    }

    return preview.toString();
  } catch {
    return url;
  }
}

export function extractHttpUrls(text: string): string[] {
  const matches = text.match(/https?:\/\/[^\s<>"'`]+/gi) ?? [];
  const unique = new Set<string>();

  for (const match of matches) {
    const cleaned = match.replace(/[),.;!?]+$/g, "");
    try {
      unique.add(new URL(cleaned).toString());
    } catch {
      // ignore invalid URLs
    }
  }

  return [...unique].slice(0, 8);
}

export function extractPreviewPortFromCommand(command: string): number | null {
  const patterns = [
    /\bhttp\.server\s+(\d{1,5})\b/i,
    /\b(?:next\s+dev|vite|uvicorn|flask\s+run|rails\s+s)\b[^\n]*\s(?:--port|-p)\s+(\d{1,5})\b/i,
    /\bserve\b[^\n]*\s-l\s+(\d{1,5})\b/i,
    /\b(?:--port|-p)\s+(\d{1,5})\b/i
  ];

  for (const pattern of patterns) {
    const match = command.match(pattern);
    if (!match) {
      continue;
    }

    const value = Number(match[1]);
    if (Number.isInteger(value) && value >= 1 && value <= 65535) {
      return value;
    }
  }

  return null;
}

export function extractPreviewBootstrapCommand(text: string): string | null {
  const fenced = extractFromFencedCode(text);
  if (fenced) {
    return fenced;
  }

  return extractFromRawLines(text.split("\n"));
}

function extractFromFencedCode(text: string): string | null {
  const re = /```([^\n`]*)\n?([\s\S]*?)```/g;
  let match: RegExpExecArray | null;

  while ((match = re.exec(text)) !== null) {
    const language = (match[1] ?? "").trim().toLowerCase();
    if (!isShellLanguage(language)) {
      continue;
    }

    const raw = (match[2] ?? "").split("\n");
    const candidate = extractFromRawLines(raw);
    if (candidate) {
      return candidate;
    }
  }

  return null;
}

function extractFromRawLines(lines: string[]): string | null {
  const normalized = lines.map(normalizeLine).filter(Boolean);
  if (normalized.length === 0) {
    return null;
  }

  const fromShellSection = extractShellSectionCommands(normalized);
  if (fromShellSection) {
    return fromShellSection;
  }

  const commandLines = normalized
    .map((line) => toCommandCandidate(line))
    .filter((line): line is string => Boolean(line));
  if (commandLines.length === 0) {
    return null;
  }

  const joined = commandLines.join(" && ");
  if (!looksLikePreviewServerCommand(joined)) {
    return null;
  }

  return joined;
}

function isShellLanguage(language: string): boolean {
  return (
    language === "" ||
    language === "bash" ||
    language === "sh" ||
    language === "zsh" ||
    language === "shell" ||
    language === "console"
  );
}

function normalizeLine(line: string): string {
  return line
    .trim()
    .replace(/^[`"'“”]+|[`"'“”]+$/g, "")
    .replace(/^[\-*•]\s+/, "")
    .replace(/^[$#]\s+/, "");
}

function extractShellSectionCommands(lines: string[]): string | null {
  const start = lines.findIndex((line) => /^(bash|zsh|sh|shell|console)$/i.test(line));
  if (start === -1) {
    return null;
  }

  const commandLines: string[] = [];
  for (let i = start + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (shouldStopShellSection(line)) {
      break;
    }
    const candidate = toCommandCandidate(line);
    if (candidate) {
      commandLines.push(candidate);
    }
  }

  if (commandLines.length === 0) {
    return null;
  }

  const joined = commandLines.join(" && ");
  return looksLikePreviewServerCommand(joined) ? joined : null;
}

function shouldStopShellSection(line: string): boolean {
  if (!line) {
    return false;
  }

  return (
    /^then open\b/i.test(line) ||
    /^open\b/i.test(line) ||
    /^https?:\/\//i.test(line) ||
    /^(error|failure|permissionerror)\b/i.test(line) ||
    /^run this in your local terminal\b/i.test(line)
  );
}

function toCommandCandidate(line: string): string | null {
  if (!line || /^(error|failure|permissionerror)\b/i.test(line)) {
    return null;
  }

  if (/^https?:\/\//i.test(line) || /^(then open|open preview|open)\b/i.test(line)) {
    return null;
  }

  const direct = sanitizeCommandText(line.replace(/^command:\s*/i, "").trim());
  if (/^(cd|python3?|npm|pnpm|yarn|node|npx|uvicorn|flask|rails|vite|next|serve)\b/i.test(direct)) {
    return direct;
  }

  const viaMatch = line.match(/\bvia\s+(.+)$/i);
  if (viaMatch) {
    const viaCommand = viaMatch[1]
      .replace(/\s+in\s+session\b.*$/i, "")
      .replace(/[.]+$/g, "")
      .trim();
    const cleanedVia = sanitizeCommandText(viaCommand);
    if (cleanedVia && looksLikePreviewServerCommand(cleanedVia)) {
      return cleanedVia;
    }
  }

  if (/^(server\s+is\s+running|i\s+verified|tokens?\s+used)\b/i.test(line)) {
    return null;
  }

  return looksLikePreviewServerCommand(direct) ? direct : null;
}

function sanitizeCommandText(raw: string): string {
  let text = raw.trim();

  // Some agent outputs append workspace context like "... in /Users/.../workspace".
  text = text.replace(/\s+in\s+\/[^\n]+$/i, "").trim();

  // Unwrap "/bin/zsh -lc '<command>'" wrappers to the actual command payload.
  const shellWrapper = text.match(
    /^(?:\/bin\/)?(?:zsh|bash|sh)\s+-lc\s+(["'])([\s\S]+)\1$/i
  );
  if (shellWrapper) {
    text = shellWrapper[2].trim();
  }

  return text;
}

function looksLikePreviewServerCommand(command: string): boolean {
  return (
    /\b(http\.server|python3?\s+-m\s+http\.server)\b/i.test(command) ||
    /\b(npm|pnpm|yarn)\s+run\s+(dev|start)\b/i.test(command) ||
    /\b(vite|next dev|npx serve|serve -s)\b/i.test(command) ||
    /\b(uvicorn|flask run|rails s)\b/i.test(command)
  );
}
