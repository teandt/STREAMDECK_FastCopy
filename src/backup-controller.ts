export type Phase = "idle" | "preparing" | "running" | "success" | "failure";

export interface Snapshot {
  runId: string;
  phase: Exclude<Phase, "idle">;
  updatedAt: string;
  startedAt?: string | null;
  finishedAt?: string | null;
  progressPercent?: number | null;
}

interface BackupIo {
  read(): Snapshot | undefined;
  createId(): string;
  run(jobId: string, runId: string): Promise<number>;
  recover(): Promise<number>;
  log(failureKind: string, runId: string): void;
}

export const successDisplayMs = 5_000;
const staleHeartbeatMs = 3_000;
const frameDurationMs = 250;

function active(snapshot: Snapshot | undefined): boolean {
  return snapshot?.phase === "preparing" || snapshot?.phase === "running";
}

export function runningTitle(snapshot: Snapshot, now: number): string {
  const progress = snapshot.progressPercent;
  if (typeof progress === "number" && Number.isFinite(progress) && progress >= 0 && progress <= 100) {
    return `処理中 ${Math.floor(progress)}%`;
  }
  const elapsed = Math.floor(Math.max(0, now - Date.parse(snapshot.startedAt ?? snapshot.updatedAt)) / 1000);
  const seconds = Number.isFinite(elapsed) ? elapsed : 0;
  const minutes = String(Math.floor(seconds / 60)).padStart(2, "0");
  return `処理中 ${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}

export class BackupController {
  private readonly io: BackupIo;
  private snapshot?: Snapshot;
  private pendingId?: string;
  private launchFailure = false;
  private recovering = false;

  constructor(io: BackupIo) {
    this.io = io;
  }

  refresh(now = Date.now()): void {
    const latest = this.io.read();
    if (!latest) return;

    if (latest.runId !== this.snapshot?.runId) this.launchFailure = false;
    this.snapshot = latest;
    if (active(latest) && now - Date.parse(latest.updatedAt) >= staleHeartbeatMs && !this.recovering) {
      this.recovering = true;
      void this.io.recover()
        .catch(() => this.io.log("recovery-unavailable", latest.runId))
        .finally(() => { this.recovering = false; });
    }
  }

  press(jobId: string, now = Date.now()): boolean {
    this.refresh(now);
    const phase = this.phase(now);
    if (this.pendingId || (phase !== "idle" && phase !== "failure")) return false;

    const id = this.io.createId();
    this.pendingId = id;
    this.launchFailure = false;
    void this.io.run(jobId, id)
      .then((code) => this.finishLaunch(id, code))
      .catch(() => this.finishLaunch(id));
    return true;
  }

  view(now = Date.now(), idleTitle = ""): { image: string; title: string } {
    const phase = this.phase(now);
    if (phase === "running" && this.snapshot) {
      const frame = Math.floor(now / frameDurationMs) % 4 + 1;
      return { image: `icon/running-0${frame}.svg`, title: runningTitle(this.snapshot, now) };
    }
    const titles = { idle: idleTitle, preparing: "準備中", success: "成功", failure: "失敗" };
    const staticPhase = phase === "running" ? "preparing" : phase;
    return { image: `icon/${staticPhase}.svg`, title: titles[staticPhase] };
  }

  private phase(now: number): Phase {
    if (this.pendingId && this.pendingId !== this.snapshot?.runId) return "preparing";
    if (this.launchFailure) return "failure";
    const snapshot = this.snapshot;
    if (!snapshot) return "idle";
    if (snapshot.phase === "success" && now >= Date.parse(snapshot.finishedAt ?? snapshot.updatedAt) + successDisplayMs) {
      return "idle";
    }
    return snapshot.phase;
  }

  private finishLaunch(id: string, code?: number): void {
    if (this.pendingId !== id) return;
    this.refresh();
    this.pendingId = undefined;
    if (this.snapshot?.runId === id || (code === 2 && this.phase(Date.now()) !== "idle")) return;
    this.launchFailure = true;
    this.io.log("helper-start-or-state", id);
  }
}
