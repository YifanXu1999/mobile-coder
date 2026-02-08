const DENY_PATTERNS: RegExp[] = [
  /rm\s+-rf\s+\//i,
  /:\(\)\s*\{\s*:\|:&\s*\};:/,
  /mkfs\b/i,
  /dd\s+if=/i,
  /shutdown\b/i,
  /reboot\b/i,
  /poweroff\b/i,
  /halt\b/i,
  /(curl|wget)\b[^\n]*\|\s*(sh|bash)/i,
  /nc\b[^\n]*\s-e\s/i,
  /while\s+true\s*;\s*do/i
];

export function validateCommandSafety(command: string): { safe: boolean; reason?: string } {
  for (const pattern of DENY_PATTERNS) {
    if (pattern.test(command)) {
      return {
        safe: false,
        reason: `Command rejected by policy: ${pattern}`
      };
    }
  }

  return { safe: true };
}
