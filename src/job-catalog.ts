import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

export type ConfiguredJob = { id: string; key: string; label: string; visible?: boolean };

export class JobCatalog {
  private content?: string | null;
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
      content = readFileSync(this.configPath, "utf8");
    } catch {
      // Configuration can be added or corrected while Stream Deck is open.
    }
    if (!force && content === this.content) return;
    this.content = content;
    this.entries.clear();
    if (content === null) return;

    // The helper supplies the same registration keys it uses for locking and state.
    const catalog = spawnSync(this.helperPath, ["catalog"], {
      encoding: "utf8", timeout: 2_000, windowsHide: true, stdio: ["ignore", "pipe", "ignore"],
    });
    if (catalog.status !== 0) return;
    try {
      const jobs: ConfiguredJob[] = JSON.parse(catalog.stdout);
      for (const job of jobs) this.entries.set(job.id, job);
    } catch {
      this.entries.clear();
    }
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
