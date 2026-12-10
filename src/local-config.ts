import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, win32 } from "node:path";

export function readConfig(path: string): string | undefined {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

export function parseConfig(content: string | undefined): Record<string, unknown> {
  if (content === undefined) return {};
  const config: unknown = JSON.parse(content.replace(/^\uFEFF/, ""));
  if (typeof config !== "object" || config === null || Array.isArray(config)) {
    throw new SyntaxError("Expected a configuration object");
  }
  return config as Record<string, unknown>;
}

export function fastCopyPath(config: Record<string, unknown>): string {
  // The C# reader matches JSON property names case insensitively.
  const value = Object.entries(config).findLast(([key]) => key.toLowerCase() === "fcppath")?.[1];
  return typeof value === "string" ? value : "";
}

function isFastCopyPath(path: string): boolean {
  return win32.isAbsolute(path) && win32.parse(path).root.length > 1
    && !/[\\/]$/.test(path) && win32.basename(path).toLowerCase() === "fcp.exe";
}

export function fastCopyExists(path: string): boolean {
  try {
    return isFastCopyPath(path) && statSync(path).isFile();
  } catch {
    return false;
  }
}

export type SaveError = "invalid-path" | "missing-executable" | "read-config" | "write-config";

export function saveFastCopyPath(path: string, value: unknown): SaveError | undefined {
  const executable = typeof value === "string" ? value.trim().replace(/^"(.*)"$/, "$1") : "";
  if (!isFastCopyPath(executable)) return "invalid-path";
  if (!fastCopyExists(executable)) return "missing-executable";
  if (!isAbsolute(path)) return "write-config";

  let config: Record<string, unknown>;
  try {
    config = parseConfig(readConfig(path));
  } catch {
    return "read-config";
  }

  for (const key of Object.keys(config)) {
    if (key.toLowerCase() === "fcppath") delete config[key];
  }
  config.fcpPath = executable;

  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(temporary, `${JSON.stringify(config, null, 2)}\n`, { flag: "wx" });
    renameSync(temporary, path);
  } catch {
    try { rmSync(temporary, { force: true }); } catch { /* Keep the original save error. */ }
    return "write-config";
  }
}
