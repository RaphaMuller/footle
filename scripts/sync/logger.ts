function timestamp(): string {
  return new Date().toISOString().slice(11, 19);
}

export function logStep(scope: string, message: string): void {
  console.log(`[${timestamp()}] [${scope}] ${message}`);
}

export function logWarn(scope: string, message: string): void {
  console.warn(`[${timestamp()}] [${scope}] WARN: ${message}`);
}

export function logProgress(
  scope: string,
  current: number,
  total: number,
  extra?: string
): void {
  const safeTotal = Math.max(1, total);
  const ratio = Math.min(1, current / safeTotal);
  const pct = Math.round(ratio * 100);
  const width = 20;
  const filled = Math.round(ratio * width);
  const bar = `${"#".repeat(filled)}${"-".repeat(width - filled)}`;
  const suffix = extra ? ` | ${extra}` : "";
  console.log(`[${timestamp()}] [${scope}] [${bar}] ${String(pct).padStart(3)}% (${current}/${safeTotal})${suffix}`);
}
