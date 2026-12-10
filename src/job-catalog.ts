import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { fastCopyExists, fastCopyPath, parseConfig, readConfig, saveFastCopyPath, type SaveError } from "./local-config.ts";

export type ConfiguredJob = { id: string; key: string; label: string; visible?: boolean };
type CatalogStatus = "unconfigured" | "read-config" | "missing-executable" | "catalog-error" | "ini-unavailable" | "ready";

export class JobCatalog {
  private content?: string | null;
  private status: CatalogStatus = "unconfigured";
  private executable = "";
  private readonly entries = new Map<string, ConfiguredJob>();
  private readonly configPath: string;
  private readonly helperPath: string;

  constructor(runtimePath: string, helperPath: string) {
    this.configPath = join(runtimePath, "config.json");
    this.helperPath = helperPath;
  }

  refresh(force = false): void {
    let content: string | null = null;
    try {
      content = readConfig(this.configPath) ?? null;
    } catch {
      this.content = undefined;
      this.clear("read-config");
      return;
    }
    if (!force && content === this.content) return;
    this.content = content;
    this.clear("unconfigured");
    if (content === null) return;
    try {
      this.executable = fastCopyPath(parseConfig(content));
    } catch {
      this.status = "read-config";
      return;
    }
    if (!this.executable) return;
    if (!fastCopyExists(this.executable)) {
      this.status = "missing-executable";
      return;
    }

    // The helper supplies the same registration keys it uses for locking and state.
    this.status = "catalog-error";
    const catalog = spawnSync(this.helperPath, ["catalog", "--status"], {
      encoding: "utf8", timeout: 2_000, windowsHide: true, stdio: ["ignore", "pipe", "ignore"],
    });
    if (catalog.status !== 0) return;
    try {
      const { jobs, iniReadable }: { jobs: ConfiguredJob[]; iniReadable: boolean } = JSON.parse(catalog.stdout);
      for (const job of jobs) this.entries.set(job.id, job);
      this.status = iniReadable ? "ready" : "ini-unavailable";
    } catch {
      this.entries.clear();
    }
  }

  private clear(status: CatalogStatus): void {
    this.entries.clear();
    this.executable = "";
    this.status = status;
  }

  savePath(value: unknown): SaveError | undefined {
    const error = saveFastCopyPath(this.configPath, value);
    if (!error) this.refresh(true);
    return error;
  }

  get settings(): { fcpPath: string; status: CatalogStatus } {
    return { fcpPath: this.executable, status: this.status };
  }

  get(jobId: string): ConfiguredJob | undefined {
    return this.entries.get(jobId);
  }

  options(currentId: string): { id: string; label: string }[] {
    return Array.from(this.entries.values())
      .filter((job) => job.visible !== false || job.id === currentId)
      .map(({ id, label }) => ({ id, label }));
  }
}
